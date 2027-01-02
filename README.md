# mgate

mgate is a LAN inventory and availability dashboard for networks you administer. It combines a bounded TCP service scan, a continuous latency wall, and DNS/TLS certificate observations in a native desktop app.

## Features

- Discover local private IPv4 subnets and scan a selected subnet of at most 256 addresses.
- Check a short, explicitly selected list of TCP ports (up to 8 per scan).
- Keep up to 12 private-LAN targets on a live TCP latency wall with rolling graphs.
- Resolve DNS and inspect the presented TLS certificate expiry date for a hostname.
- Export the current scan, latency history, and certificate checks as a JSON report.
- Built with Wails, Preact, Fluent UI Web Components, and locally bundled Selawik fonts.

Scans are deliberately limited to RFC 1918 IPv4 addresses and small subnets. The latency wall measures TCP connection time on the selected port, not ICMP echo time. TLS checks report the certificate presented by the server; they do not assess the certificate chain or establish that a site is trustworthy. Only scan systems and networks for which you have permission.

## Development

Requirements: Go 1.23+, Node.js 20+, npm, and the platform prerequisites listed in the [Wails installation guide](https://wails.io/docs/gettingstarted/installation).

```sh
cd frontend
npm ci
npm run build
cd ..
go run .
```

For live development, install the Wails CLI and run `wails dev`.

## Build

The [GitHub Actions workflow](.github/workflows/build.yml) builds Linux, macOS, and Windows artifacts. Windows CI additionally creates an **unsigned** MSIX package using [the package manifest](msix/Package.appxmanifest) and [the packaging script](scripts/package-msix.ps1). Sign the package with an organization-issued certificate before distributing it.

Manual native build:

```sh
wails build
```

## Bundled assets

All runtime UI dependencies and the Selawik font are installed from npm and bundled into the application; no external CDN is used. Selawik is distributed under the SIL Open Font License, included with the `@fontsource/selawik` package. Fluent UI Web Components are MIT licensed.
