package main

import (
	"context"
	"crypto/tls"
	"fmt"
	"net"
	"sort"
	"strings"
	"time"
)

type App struct {
	ctx context.Context
}

func NewApp() *App {
	return &App{}
}

func (a *App) startup(ctx context.Context) {
	a.ctx = ctx
}

type LocalNetwork struct {
	Name      string `json:"name"`
	Interface string `json:"interface"`
	CIDR      string `json:"cidr"`
}

func (a *App) GetLocalNetworks() ([]LocalNetwork, error) {
	interfaces, err := net.Interfaces()
	if err != nil {
		return nil, fmt.Errorf("list network interfaces: %w", err)
	}

	networks := make([]LocalNetwork, 0)
	for _, iface := range interfaces {
		if iface.Flags&net.FlagUp == 0 || iface.Flags&net.FlagLoopback != 0 {
			continue
		}
		addresses, err := iface.Addrs()
		if err != nil {
			return nil, fmt.Errorf("list addresses for interface %s: %w", iface.Name, err)
		}
		for _, address := range addresses {
			ip, subnet, err := net.ParseCIDR(address.String())
			if err != nil || ip.To4() == nil || !ip.IsPrivate() {
				continue
			}
			networks = append(networks, LocalNetwork{
				Name:      fmt.Sprintf("%s · %s", iface.Name, subnet.String()),
				Interface: iface.Name,
				CIDR:      subnet.String(),
			})
		}
	}
	sort.Slice(networks, func(i, j int) bool { return networks[i].CIDR < networks[j].CIDR })
	return networks, nil
}

type HostResult struct {
	Address string  `json:"address"`
	Ports   []int   `json:"ports"`
	Latency float64 `json:"latency"`
}

type scanJob struct {
	address string
	port    int
}

func (a *App) ScanLAN(cidr string, portText string) ([]HostResult, error) {
	hosts, err := privateLANHosts(cidr)
	if err != nil {
		return nil, err
	}
	ports, err := parsePorts(portText)
	if err != nil {
		return nil, err
	}

	jobs := make(chan scanJob)
	type response struct {
		address string
		port    int
		latency float64
	}
	results := make(chan response)
	workerCount := min(32, len(hosts)*len(ports))
	for range workerCount {
		go func() {
			for job := range jobs {
				started := time.Now()
				conn, err := net.DialTimeout("tcp", net.JoinHostPort(job.address, fmt.Sprint(job.port)), 450*time.Millisecond)
				if err != nil {
					results <- response{address: job.address, port: job.port}
					continue
				}
				_ = conn.Close()
				results <- response{address: job.address, port: job.port, latency: float64(time.Since(started).Microseconds()) / 1000}
			}
		}()
	}

	go func() {
		for _, host := range hosts {
			for _, port := range ports {
				jobs <- scanJob{address: host, port: port}
			}
		}
		close(jobs)
	}()

	aggregated := make(map[string]*HostResult)
	for range len(hosts) * len(ports) {
		result := <-results
		if result.latency <= 0 {
			continue
		}
		host := aggregated[result.address]
		if host == nil {
			host = &HostResult{Address: result.address}
			aggregated[result.address] = host
		}
		host.Ports = append(host.Ports, result.port)
		if host.Latency == 0 || result.latency < host.Latency {
			host.Latency = result.latency
		}
	}

	found := make([]HostResult, 0, len(aggregated))
	for _, host := range aggregated {
		sort.Ints(host.Ports)
		found = append(found, *host)
	}
	sort.Slice(found, func(i, j int) bool { return found[i].Address < found[j].Address })
	return found, nil
}

type LatencySample struct {
	Address  string  `json:"address"`
	Port     int     `json:"port"`
	Latency  float64 `json:"latency"`
	Reachable bool   `json:"reachable"`
}

func (a *App) ProbeTargets(addresses []string, port int) ([]LatencySample, error) {
	if port < 1 || port > 65535 {
		return nil, fmt.Errorf("port must be between 1 and 65535")
	}
	if len(addresses) == 0 || len(addresses) > 12 {
		return nil, fmt.Errorf("provide between 1 and 12 LAN targets")
	}
	for i, address := range addresses {
		address = strings.TrimSpace(address)
		ip := net.ParseIP(address)
		if ip == nil || ip.To4() == nil || !ip.IsPrivate() {
			return nil, fmt.Errorf("%q is not a private IPv4 address", address)
		}
		addresses[i] = address
	}

	samples := make([]LatencySample, len(addresses))
	for i, address := range addresses {
		started := time.Now()
		conn, err := net.DialTimeout("tcp", net.JoinHostPort(address, fmt.Sprint(port)), 900*time.Millisecond)
		sample := LatencySample{Address: address, Port: port}
		if err == nil {
			_ = conn.Close()
			sample.Latency = float64(time.Since(started).Microseconds()) / 1000
			sample.Reachable = true
		}
		samples[i] = sample
	}
	return samples, nil
}

type CertificateReport struct {
	Host          string   `json:"host"`
	Port          int      `json:"port"`
	Addresses     []string `json:"addresses"`
	Issuer        string   `json:"issuer"`
	NotAfter      string   `json:"notAfter"`
	DaysRemaining int      `json:"daysRemaining"`
	CheckedAt     string   `json:"checkedAt"`
}

func (a *App) CheckCertificate(host string, port int) (CertificateReport, error) {
	host = strings.TrimSpace(host)
	if host == "" || strings.ContainsAny(host, "/?#@ \t\r\n") {
		return CertificateReport{}, fmt.Errorf("enter a hostname or IP address without a URL path")
	}
	if port < 1 || port > 65535 {
		return CertificateReport{}, fmt.Errorf("port must be between 1 and 65535")
	}
	if strings.Contains(host, ":") && net.ParseIP(host) == nil {
		return CertificateReport{}, fmt.Errorf("enter the host and port in separate fields")
	}

	lookupCtx, cancel := context.WithTimeout(context.Background(), 4*time.Second)
	defer cancel()
	addresses, err := net.DefaultResolver.LookupIPAddr(lookupCtx, host)
	if err != nil {
		return CertificateReport{}, fmt.Errorf("DNS lookup failed: %w", err)
	}
	resolved := make([]string, 0, len(addresses))
	for _, address := range addresses {
		resolved = append(resolved, address.IP.String())
	}
	sort.Strings(resolved)

	dialer := &net.Dialer{Timeout: 5 * time.Second}
	connection, err := tlsDialObservational(dialer, host, port)
	if err != nil {
		return CertificateReport{}, fmt.Errorf("TLS handshake failed: %w", err)
	}
	defer connection.Close()

	certificate := connection.ConnectionState().PeerCertificates[0]
	now := time.Now()
	return CertificateReport{
		Host:          host,
		Port:          port,
		Addresses:     resolved,
		Issuer:        certificate.Issuer.CommonName,
		NotAfter:      certificate.NotAfter.UTC().Format(time.RFC3339),
		DaysRemaining: int(certificate.NotAfter.Sub(now).Hours() / 24),
		CheckedAt:     now.UTC().Format(time.RFC3339),
	}, nil
}
