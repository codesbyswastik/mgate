package main

import (
	"crypto/tls"
	"fmt"
	"net"
	"strconv"
	"strings"
	"time"
)

func privateLANHosts(cidr string) ([]string, error) {
	ip, subnet, err := net.ParseCIDR(strings.TrimSpace(cidr))
	if err != nil || ip.To4() == nil || !ip.IsPrivate() {
		return nil, fmt.Errorf("choose a private IPv4 subnet")
	}
	ones, bits := subnet.Mask.Size()
	hostBits := bits - ones
	if hostBits < 0 || hostBits > 8 {
		return nil, fmt.Errorf("subnet is too large; use a private subnet with at most 256 addresses")
	}

	base := subnet.IP.To4()
	start := uint32(base[0])<<24 | uint32(base[1])<<16 | uint32(base[2])<<8 | uint32(base[3])
	size := uint32(1) << hostBits
	first, last := start, start+size-1
	if hostBits > 1 {
		first++
		last--
	}
	hosts := make([]string, 0, size)
	for value := first; value <= last; value++ {
		address := net.IPv4(byte(value>>24), byte(value>>16), byte(value>>8), byte(value))
		if address.IsPrivate() {
			hosts = append(hosts, address.String())
		}
	}
	return hosts, nil
}

func parsePorts(raw string) ([]int, error) {
	parts := strings.Split(raw, ",")
	if len(parts) == 0 || len(parts) > 8 {
		return nil, fmt.Errorf("provide between 1 and 8 TCP ports")
	}
	ports := make([]int, 0, len(parts))
	seen := make(map[int]bool)
	for _, part := range parts {
		port, err := strconv.Atoi(strings.TrimSpace(part))
		if err != nil || port < 1 || port > 65535 {
			return nil, fmt.Errorf("ports must be TCP port numbers from 1 to 65535")
		}
		if !seen[port] {
			seen[port] = true
			ports = append(ports, port)
		}
	}
	if len(ports) == 0 {
		return nil, fmt.Errorf("provide at least one TCP port")
	}
	return ports, nil
}

func tlsDialObservational(dialer *net.Dialer, host string, port int) (*tls.Conn, error) {
	address := net.JoinHostPort(host, strconv.Itoa(port))
	raw, err := dialer.Dial("tcp", address)
	if err != nil {
		return nil, err
	}
	connection := tls.Client(raw, &tls.Config{
		ServerName:         host,
		InsecureSkipVerify: true,
		MinVersion:         tls.VersionTLS12,
	})
	_ = connection.SetDeadline(time.Now().Add(5 * time.Second))
	if err := connection.Handshake(); err != nil {
		_ = raw.Close()
		return nil, err
	}
	state := connection.ConnectionState()
	if len(state.PeerCertificates) == 0 {
		_ = connection.Close()
		return nil, fmt.Errorf("server did not present a certificate")
	}
	_ = connection.SetDeadline(time.Time{})
	return connection, nil
}
