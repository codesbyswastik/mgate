import { useEffect, useMemo, useState } from "preact/hooks";

type Section = "overview" | "lan" | "certificates";
type LatencyPoint = { time: number; latency: number };

const app = () => window.go.main.App;
const defaultPorts = "22, 80, 443, 8080";

function Icon({ name }: { name: string }) {
  const paths: Record<string, string> = {
    grid: "M3 3h7v7H3z M14 3h7v7h-7z M14 14h7v7h-7z M3 14h7v7H3z",
    lan: "M12 3v5m0 0-5 4m5-4 5 4M7 12v5m10-5v5M4 17h6m4 0h6",
    shield: "M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11Zm-3-11 2 2 4-4",
    download: "M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4m4-5 5 5 5-5m-5 5V3",
    refresh: "M20 7v5h-5M4 17v-5h5m-4.1-3A8 8 0 0 1 18 6l2 6M4 12l2 6a8 8 0 0 0 13.1-3",
    arrow: "M7 17 17 7M7 7h10v10",
    signal: "M2 20h.01M7 20v-4m5 4V10m5 10V4m5 16v-7",
    pulse: "M3 12h4l3-8 4 16 3-8h4",
    clock: "M12 8v4l3 2m6-2a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z",
    check: "m5 12 4 4L19 6",
  };
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
      <path d={paths[name] ?? paths.grid} />
    </svg>
  );
}

function Sparkline({ points }: { points: LatencyPoint[] }) {
  const width = 300;
  const height = 66;
  const max = Math.max(20, ...points.map((point) => point.latency));
  const min = Math.min(0, ...points.map((point) => point.latency));
  const coordinates = points.map((point, index) => {
    const x = points.length < 2 ? width : (index / (points.length - 1)) * width;
    const y = height - ((point.latency - min) / (max - min || 1)) * (height - 10) - 5;
    return `${x},${y}`;
  });
  const line = coordinates.length > 1 ? `M ${coordinates.join(" L ")}` : "";
  const area = line ? `${line} L ${width},${height} L 0,${height} Z` : "";

  return (
    <svg class="sparkline" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" role="img" aria-label="Recent TCP latency graph">
      <defs>
        <linearGradient id="latency-fill" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stop-color="#7c92ff" stop-opacity=".28" />
          <stop offset="100%" stop-color="#7c92ff" stop-opacity="0" />
        </linearGradient>
      </defs>
      <path class="sparkline-area" d={area} />
      <path class="sparkline-line" d={line} />
      {points.length < 2 && <text x="0" y="38" class="chart-placeholder">Waiting for samples…</text>}
    </svg>
  );
}

function formatTime(timestamp: number) {
  return new Date(timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

export function App() {
  const [section, setSection] = useState<Section>("overview");
  const [networks, setNetworks] = useState<LocalNetwork[]>([]);
  const [selectedCIDR, setSelectedCIDR] = useState("");
  const [ports, setPorts] = useState(defaultPorts);
  const [scanResults, setScanResults] = useState<HostResult[]>([]);
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState("");
  const [targetText, setTargetText] = useState("");
  const [monitorPort, setMonitorPort] = useState(443);
  const [monitoring, setMonitoring] = useState(false);
  const [history, setHistory] = useState<Record<string, LatencyPoint[]>>({});
  const [latestSamples, setLatestSamples] = useState<Record<string, LatencySample>>({});
  const [certHost, setCertHost] = useState("");
  const [certPort, setCertPort] = useState(443);
  const [certificate, setCertificate] = useState<CertificateReport | null>(null);
  const [checkingCert, setCheckingCert] = useState(false);
  const [certError, setCertError] = useState("");
  const [bootError, setBootError] = useState("");

  const targets = useMemo(
    () => [...new Set(targetText.split(/[,\s]+/).map((target) => target.trim()).filter(Boolean))].slice(0, 12),
    [targetText],
  );
  const reachableCount = Object.values(latestSamples).filter((sample) => sample.reachable).length;
  const averageLatency = useMemo(() => {
    const values = Object.values(latestSamples).filter((sample) => sample.reachable).map((sample) => sample.latency);
    return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;
  }, [latestSamples]);
  const lastUpdated = Object.values(history).flat().reduce((latest, point) => Math.max(latest, point.time), 0);

  useEffect(() => {
    let active = true;
    app().GetLocalNetworks()
      .then((availableNetworks) => {
        if (!active) return;
        setNetworks(availableNetworks);
        if (availableNetworks.length) setSelectedCIDR(availableNetworks[0].cidr);
      })
      .catch((error: unknown) => active && setBootError(String(error)));
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!monitoring || targets.length === 0) return;
    let active = true;
    let timeout: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const samples = await app().ProbeTargets(targets, monitorPort);
        if (!active) return;
        const now = Date.now();
        setLatestSamples(Object.fromEntries(samples.map((sample) => [sample.address, sample])));
        setHistory((previous) => {
          const next = { ...previous };
          for (const sample of samples) {
            if (!sample.reachable) continue;
            next[sample.address] = [...(next[sample.address] ?? []), { time: now, latency: sample.latency }].slice(-36);
          }
          return next;
        });
      } catch (error) {
        if (active) setScanError(String(error));
      }
      if (active) timeout = setTimeout(poll, 2000);
    };
    void poll();
    return () => {
      active = false;
      clearTimeout(timeout);
    };
  }, [monitoring, targetText, monitorPort]);

  const runScan = async () => {
    if (!selectedCIDR) {
      setScanError("Select an available private network interface first.");
      return;
    }
    setScanning(true);
    setScanError("");
    try {
      const results = await app().ScanLAN(selectedCIDR, ports);
      setScanResults(results);
    } catch (error) {
      setScanError(String(error));
    } finally {
      setScanning(false);
    }
  };

  const checkCertificate = async () => {
    setCheckingCert(true);
    setCertError("");
    try {
      const result = await app().CheckCertificate(certHost, certPort);
      setCertificate(result);
    } catch (error) {
      setCertError(String(error));
      setCertificate(null);
    } finally {
      setCheckingCert(false);
    }
  };

  const exportReport = () => {
    const report = {
      application: "mgate",
      exportedAt: new Date().toISOString(),
      scan: { cidr: selectedCIDR, ports, devices: scanResults },
      latency: {
        port: monitorPort,
        samples: Object.fromEntries(
          Object.entries(history).map(([address, points]) => [address, points.map((point) => ({ ...point, time: new Date(point.time).toISOString() }))]),
        ),
      },
      certificates: certificate ? [certificate] : [],
    };
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2)], { type: "application/json" }));
    link.download = `mgate-report-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    URL.revokeObjectURL(link.href);
  };

  const navigate = (next: Section) => {
    setSection(next);
    document.getElementById(next)?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const addDiscoveredTargets = () => {
    setTargetText(scanResults.slice(0, 12).map((host) => host.address).join(", "));
    setSection("overview");
    document.getElementById("latency-wall")?.scrollIntoView({ behavior: "smooth", block: "center" });
  };

  const expiryLabel = certificate
    ? certificate.daysRemaining < 0
      ? "Expired"
      : certificate.daysRemaining < 30
        ? "Renew soon"
        : "Healthy"
    : "";

  return (
    <div class="app-shell">
      <aside class="sidebar">
        <div class="brand-lockup">
          <div class="brand-mark"><span>m</span><i /></div>
          <div><strong>mgate</strong><small>NETWORK HEALTH</small></div>
        </div>
        <div class="workspace-label">WORKSPACE</div>
        <nav class="navigation" aria-label="Primary">
          <button class={`nav-item ${section === "overview" ? "selected" : ""}`} onClick={() => navigate("overview")}>
            <Icon name="grid" /><span>Overview</span>
          </button>
          <button class={`nav-item ${section === "lan" ? "selected" : ""}`} onClick={() => navigate("lan")}>
            <Icon name="lan" /><span>LAN inventory</span>
          </button>
          <button class={`nav-item ${section === "certificates" ? "selected" : ""}`} onClick={() => navigate("certificates")}>
            <Icon name="shield" /><span>DNS & certificates</span>
          </button>
        </nav>
        <div class="sidebar-bottom">
          <div class="privacy-card">
            <span class="privacy-icon"><Icon name="shield" /></span>
            <strong>Private by design</strong>
            <p>LAN scanning is restricted to private IPv4 subnets with a 256-address cap.</p>
          </div>
          <div class="sidebar-version"><span class="online-dot" /> Local workstation <span class="version-tag">v1.0</span></div>
        </div>
      </aside>

      <main class="main-content" id="overview">
        <header class="topbar">
          <div class="breadcrumb"><span>Workspace</span><span class="crumb-slash">/</span><strong>Network health</strong></div>
          <div class="topbar-actions">
            <span class="live-status"><span class="online-dot" /> Monitoring ready</span>
            <span class="avatar">M</span>
          </div>
        </header>

        <div class="page-content">
          {bootError && <div class="notice notice-error">{bootError}</div>}
          <section class="page-heading">
            <div>
              <div class="eyebrow"><span class="eyebrow-line" /> YOUR NETWORK AT A GLANCE</div>
              <h1>Network health<span class="heading-period">.</span></h1>
              <p class="subtitle">A clearer view of your local network, one heartbeat at a time.</p>
            </div>
            <div class="heading-buttons">
              <fluent-button appearance="outline" class="export-button" onClick={exportReport}>
                <Icon name="download" /> Export report
              </fluent-button>
              <fluent-button appearance="accent" class="scan-button" onClick={runScan} disabled={scanning}>
                {scanning ? <fluent-progress-ring /> : <Icon name="refresh" />}
                {scanning ? "Scanning…" : "Scan LAN"}
              </fluent-button>
            </div>
          </section>

          <section class="metric-grid" aria-label="Network summary">
            <fluent-card class="metric-card">
              <div class="metric-top"><span class="metric-icon purple"><Icon name="lan" /></span><span class="metric-caption">LIVE INVENTORY</span></div>
              <div class="metric-value">{scanResults.length}<span class="metric-unit"> devices</span></div>
              <div class="metric-foot"><span class="metric-indicator" /> {scanResults.length ? "Responding on selected ports" : "No scan results yet"}</div>
            </fluent-card>
            <fluent-card class="metric-card">
              <div class="metric-top"><span class="metric-icon green"><Icon name="signal" /></span><span class="metric-caption">AVAILABLE NOW</span></div>
              <div class="metric-value">{reachableCount}<span class="metric-unit"> / {targets.length || 0}</span></div>
              <div class="metric-foot"><span class="metric-indicator green-indicator" /> TCP endpoint availability</div>
            </fluent-card>
            <fluent-card class="metric-card">
              <div class="metric-top"><span class="metric-icon blue"><Icon name="pulse" /></span><span class="metric-caption">AVG. TCP LATENCY</span></div>
              <div class="metric-value">{averageLatency ? averageLatency.toFixed(1) : "—"}<span class="metric-unit">{averageLatency ? " ms" : ""}</span></div>
              <div class="metric-foot"><span class="metric-indicator blue-indicator" /> {lastUpdated ? `Updated ${formatTime(lastUpdated)}` : "Waiting for monitor samples"}</div>
            </fluent-card>
          </section>

          <section class="content-grid">
            <fluent-card class="panel latency-panel" id="latency-wall">
              <div class="panel-header">
                <div>
                  <div class="panel-kicker"><span class="live-pulse" /> LIVE MONITOR</div>
                  <h2>Latency wall</h2>
                  <p class="panel-description">Connection time to selected TCP endpoints</p>
                </div>
                <div class="panel-tools">
                  <span class={`monitor-chip ${monitoring ? "is-live" : ""}`}><span />{monitoring ? "LIVE" : "PAUSED"}</span>
                  <fluent-button appearance={monitoring ? "outline" : "accent"} class="compact-button" onClick={() => setMonitoring((value) => !value)} disabled={!targets.length}>
                    {monitoring ? "Pause" : "Start monitoring"}
                  </fluent-button>
                </div>
              </div>
              <div class="monitor-controls">
                <label class="field-label" for="monitor-targets">PRIVATE IP TARGETS</label>
                <input id="monitor-targets" class="text-input target-input" value={targetText} onInput={(event) => setTargetText((event.currentTarget as HTMLInputElement).value)} placeholder="192.168.1.1, 192.168.1.20" />
                <label class="field-label port-label" for="monitor-port">PORT</label>
                <input id="monitor-port" class="text-input port-input" type="number" min="1" max="65535" value={monitorPort} onInput={(event) => setMonitorPort(Number((event.currentTarget as HTMLInputElement).value))} />
                {scanResults.length > 0 && <button class="text-action" onClick={addDiscoveredTargets}>Use discovered</button>}
              </div>
              {scanError && <div class="inline-error">{scanError}</div>}
              <div class="graph-list">
                {targets.length === 0 ? (
                  <div class="empty-state"><span class="empty-icon"><Icon name="pulse" /></span><strong>No targets yet</strong><p>Enter private LAN IPs, or scan your LAN and add discovered devices.</p></div>
                ) : targets.map((target) => {
                  const sample = latestSamples[target];
                  const points = history[target] ?? [];
                  return (
                    <div class="graph-row" key={target}>
                      <div class="graph-device">
                        <span class={`device-dot ${sample?.reachable ? "reachable" : monitoring ? "unreachable" : ""}`} />
                        <div><strong>{target}</strong><small>TCP · port {monitorPort}</small></div>
                      </div>
                      <div class="graph-plot"><Sparkline points={points} /><div class="graph-axis"><span>{points.length ? formatTime(points[0].time) : "—"}</span><span>now</span></div></div>
                      <div class="graph-value">{sample?.reachable ? <><strong>{sample.latency.toFixed(1)}</strong><small>ms</small></> : <span class="no-sample">{monitoring ? "No reply" : "—"}</span>}</div>
                    </div>
                  );
                })}
              </div>
              <div class="panel-footer"><span><Icon name="clock" /> Sampling every 2 seconds</span><span>TCP connect · 36 point history</span></div>
            </fluent-card>

            <fluent-card class="panel scan-summary">
              <div class="panel-header compact-header">
                <div><div class="panel-kicker">QUICK INSIGHT</div><h2>Local network</h2></div>
                <span class="summary-network-icon"><Icon name="lan" /></span>
              </div>
              <div class="network-summary-main">
                <span class="network-label">SELECTED SUBNET</span>
                <strong>{selectedCIDR || "No private network found"}</strong>
                <span class="network-interface">{networks.find((network) => network.cidr === selectedCIDR)?.interface ?? "Check your active network connection"}</span>
              </div>
              <div class="summary-divider" />
              <div class="summary-stat"><span>Devices found</span><strong>{scanResults.length}</strong></div>
              <div class="summary-stat"><span>Open TCP ports</span><strong>{scanResults.reduce((sum, host) => sum + host.ports.length, 0)}</strong></div>
              <div class="summary-safety"><Icon name="shield" /><p>mgate only scans private IPv4 addresses and caps each scan at 256 addresses.</p></div>
            </fluent-card>
          </section>

          <section class="panel-section" id="lan">
            <div class="section-title-row">
              <div><div class="panel-kicker">DISCOVERY</div><h2>LAN inventory</h2><p class="panel-description">Identify devices responding on the TCP ports you choose.</p></div>
              {scanResults.length > 0 && <button class="text-action" onClick={addDiscoveredTargets}>Add devices to latency wall <Icon name="arrow" /></button>}
            </div>
            <fluent-card class="panel inventory-panel">
              <div class="scan-controls">
                <label class="control-group"><span class="field-label">PRIVATE SUBNET</span>
                  {networks.length ? (
                    <select class="text-input" value={selectedCIDR} onChange={(event) => setSelectedCIDR((event.currentTarget as HTMLSelectElement).value)}>
                      {networks.map((network) => <option value={network.cidr} key={network.cidr}>{network.name}</option>)}
                    </select>
                  ) : <input class="text-input" value={selectedCIDR} onInput={(event) => setSelectedCIDR((event.currentTarget as HTMLInputElement).value)} placeholder="192.168.1.0/24" />}
                </label>
                <label class="control-group ports-group"><span class="field-label">TCP PORTS <small>(max 8)</small></span><input class="text-input" value={ports} onInput={(event) => setPorts((event.currentTarget as HTMLInputElement).value)} placeholder="22, 80, 443, 8080" /></label>
                <fluent-button appearance="accent" class="scan-button inventory-scan" onClick={runScan} disabled={scanning || !selectedCIDR}>
                  {scanning ? <fluent-progress-ring /> : <Icon name="refresh" />}{scanning ? "Scanning…" : "Scan subnet"}
                </fluent-button>
              </div>
              <div class="inventory-table">
                <div class="table-head"><span>DEVICE / IP ADDRESS</span><span>OPEN PORTS</span><span>TCP LATENCY</span><span>STATUS</span></div>
                {scanning && <div class="table-state"><fluent-progress-ring /> Checking the selected private subnet…</div>}
                {!scanning && scanResults.length === 0 && <div class="table-state empty-table">No devices to show yet. Choose a subnet and scan the ports you administer.</div>}
                {!scanning && scanResults.map((host) => (
                  <div class="table-row" key={host.address}>
                    <div class="host-cell"><span class="host-avatar"><Icon name="grid" /></span><div><strong>{host.address}</strong><small>{networks.find((network) => network.cidr === selectedCIDR)?.interface ?? "LAN device"}</small></div></div>
                    <div class="port-list">{host.ports.map((port) => <fluent-badge appearance="outline" key={port}>{port}</fluent-badge>)}</div>
                    <strong class="latency-cell">{host.latency.toFixed(1)} ms</strong>
                    <span class="status-pill"><span /> Responding</span>
                  </div>
                ))}
              </div>
            </fluent-card>
          </section>

          <section class="panel-section cert-section" id="certificates">
            <div class="section-title-row">
              <div><div class="panel-kicker">EXTERNAL HEALTH</div><h2>DNS & TLS certificates</h2><p class="panel-description">Resolve a hostname and inspect its presented TLS certificate expiry.</p></div>
            </div>
            <fluent-card class="panel cert-panel">
              <div class="cert-form">
                <label class="control-group cert-host-group"><span class="field-label">HOSTNAME</span><input class="text-input" value={certHost} onInput={(event) => setCertHost((event.currentTarget as HTMLInputElement).value)} onKeyDown={(event) => event.key === "Enter" && void checkCertificate()} placeholder="example.com" /></label>
                <label class="control-group cert-port-group"><span class="field-label">TLS PORT</span><input class="text-input" type="number" min="1" max="65535" value={certPort} onInput={(event) => setCertPort(Number((event.currentTarget as HTMLInputElement).value))} /></label>
                <fluent-button appearance="accent" class="scan-button cert-check" onClick={checkCertificate} disabled={checkingCert || !certHost.trim()}>
                  {checkingCert ? <fluent-progress-ring /> : <Icon name="shield" />}{checkingCert ? "Checking…" : "Check certificate"}
                </fluent-button>
              </div>
              {certError && <div class="inline-error">{certError}</div>}
              {certificate && <div class="certificate-result">
                <div class="cert-status-icon"><Icon name="check" /></div>
                <div class="cert-data"><div class="cert-result-heading"><strong>{certificate.host}</strong><span class={`cert-state ${certificate.daysRemaining < 30 ? "attention" : ""}`}>{expiryLabel}</span></div>
                  <div class="cert-details"><span><small>EXPIRES</small><strong>{new Date(certificate.notAfter).toLocaleString()}</strong></span><span><small>REMAINING</small><strong>{certificate.daysRemaining} days</strong></span><span><small>ISSUER</small><strong>{certificate.issuer || "Issuer name unavailable"}</strong></span><span><small>DNS ANSWERS</small><strong>{certificate.addresses.join(", ")}</strong></span></div>
                  <p class="trust-note">Certificate presentation inspected; certificate-chain trust is not evaluated.</p>
                </div>
              </div>}
              {!certificate && !certError && <div class="cert-hint"><Icon name="shield" /><span>Enter a hostname to resolve DNS and read the expiry date from the TLS certificate it presents.</span></div>}
            </fluent-card>
          </section>

          <footer class="page-footer"><span>mgate <span class="footer-dot">·</span> Built for your local network</span><span>Private LAN scans only <span class="footer-dot">·</span> All assets bundled locally</span></footer>
        </div>
      </main>
    </div>
  );
}
