package main

import (
	"reflect"
	"testing"
)

func TestPrivateLANHostsUsesNetworkAddress(t *testing.T) {
	hosts, err := privateLANHosts("192.168.10.5/30")
	if err != nil {
		t.Fatal(err)
	}
	want := []string{"192.168.10.5", "192.168.10.6"}
	if !reflect.DeepEqual(hosts, want) {
		t.Fatalf("privateLANHosts() = %v, want %v", hosts, want)
	}
}

func TestPrivateLANHostsRejectsPublicAndOversizedNetworks(t *testing.T) {
	for _, cidr := range []string{"8.8.8.0/24", "10.0.0.0/23", "not-a-subnet"} {
		if _, err := privateLANHosts(cidr); err == nil {
			t.Errorf("privateLANHosts(%q) unexpectedly succeeded", cidr)
		}
	}
}

func TestParsePortsValidatesAndDeduplicates(t *testing.T) {
	ports, err := parsePorts("80, 443, 80")
	if err != nil {
		t.Fatal(err)
	}
	if want := []int{80, 443}; !reflect.DeepEqual(ports, want) {
		t.Fatalf("parsePorts() = %v, want %v", ports, want)
	}
	for _, input := range []string{"", "0", "65536", "22,80,443,8080,8443,3000,53,445,3389"} {
		if _, err := parsePorts(input); err == nil {
			t.Errorf("parsePorts(%q) unexpectedly succeeded", input)
		}
	}
}
