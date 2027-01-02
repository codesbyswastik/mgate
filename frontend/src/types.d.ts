export {};

declare global {
  interface Window {
    go: {
      main: {
        App: {
          GetLocalNetworks(): Promise<LocalNetwork[]>;
          ScanLAN(cidr: string, ports: string): Promise<HostResult[]>;
          ProbeTargets(addresses: string[], port: number): Promise<LatencySample[]>;
          CheckCertificate(host: string, port: number): Promise<CertificateReport>;
        };
      };
    };
  }

  namespace JSX {
    interface IntrinsicElements {
      "fluent-button": JSX.HTMLAttributes;
      "fluent-text-field": JSX.HTMLAttributes;
      "fluent-card": JSX.HTMLAttributes;
      "fluent-badge": JSX.HTMLAttributes;
      "fluent-divider": JSX.HTMLAttributes;
      "fluent-progress-ring": JSX.HTMLAttributes;
    }
  }
}

interface LocalNetwork {
  name: string;
  interface: string;
  cidr: string;
}

interface HostResult {
  address: string;
  ports: number[];
  latency: number;
}

interface LatencySample {
  address: string;
  port: number;
  latency: number;
  reachable: boolean;
}

interface CertificateReport {
  host: string;
  port: number;
  addresses: string[];
  issuer: string;
  notAfter: string;
  daysRemaining: number;
  checkedAt: string;
}
