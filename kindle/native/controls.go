package main

import (
	"math"
	"time"
)

type adjustment struct {
	Profile  string  `json:"profile"`
	Expected float64 `json:"expected"`
	Step     float64 `json:"step"`
}

func (h heating) profile() string {
	if h.Auto == nil {
		return ""
	}
	if !*h.Auto {
		return "manual"
	}
	if h.Grid == nil {
		return ""
	}
	if *h.Grid == 1 {
		return "grid"
	}
	if *h.Grid == 0 {
		return "eco"
	}
	return ""
}
func (h heating) adjust(step float64) *adjustment {
	r := h.Reading
	p := h.profile()
	if r == nil || !r.Manual || r.Target == nil || r.Min == nil || r.Max == nil || p == "" || h.Sync != "Synced" || h.Pending || math.Abs(step) != 0.5 {
		return nil
	}
	if p != "manual" && (h.Desired == nil || *h.Desired != *r.Target) {
		return nil
	}
	next := *r.Target + step
	if next < *r.Min || next > *r.Max || next < 5 || next > 35 {
		return nil
	}
	return &adjustment{p, *r.Target, step}
}
func (a api) setHeating(change adjustment) string {
	var h heating
	code := a.request("heating", change, &h)
	if code == 409 {
		return "Changed · retry"
	}
	if code != 200 || h.profile() != change.Profile || h.Sync != "Synced" || h.Reading == nil || h.Reading.Target == nil || *h.Reading.Target != change.Expected+change.Step || h.Pending || (change.Profile != "manual" && (h.Desired == nil || *h.Desired != *h.Reading.Target)) {
		return "Not confirmed"
	}
	return "Target saved"
}
func (a api) setRelay(on bool) string {
	code := a.request("bluetti", map[string]bool{"relayOn": on}, nil)
	if code < 200 || code >= 300 {
		return "Not confirmed"
	}
	for i := 0; i < 3; i++ {
		if i > 0 || code == 202 {
			time.Sleep(2 * time.Second)
		}
		var r outlet
		if a.request("bluetti", nil, &r) == 200 && r.RelayOn != nil && *r.RelayOn == on {
			return "Outlet confirmed"
		}
	}
	return "Not confirmed"
}
func (v view) enabled() bool {
	return v.online && !v.data.Dashboard.HomeUnreachable && !v.busy && time.Since(v.synced) < 90*time.Second
}
func (v view) outletAvailable() bool {
	d := v.data.Dashboard
	return v.enabled() && d.BluettiControlEnabled && d.Bluetti != nil && d.Bluetti.RelayOn != nil
}
