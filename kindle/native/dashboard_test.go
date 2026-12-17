package main

import (
	"encoding/json"
	"image"
	"image/png"
	"io"
	"net/http"
	"os"
	"strings"
	"testing"
	"time"
)

type transport func(*http.Request) (*http.Response, error)

func (f transport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }
func TestReadOnly(t *testing.T) {
	c := &http.Client{Transport: transport(func(r *http.Request) (*http.Response, error) {
		if r.Method != "GET" || r.URL.Scheme != "https" || (r.URL.Path == "/app/api/dashboard" && r.URL.RawQuery != "dtek=0&history=0") || "https://"+r.Host != origin {
			t.Fatal("unexpected request")
		}
		return &http.Response{StatusCode: 401, Body: io.NopCloser(strings.NewReader(""))}, nil
	})}
	if (&sources{api: api{c, "test"}}).refresh(snapshot{}, true).valid {
		t.Fatal("401 accepted")
	}
}
func TestGrid(t *testing.T) {
	d := day{Status: "published", Windows: []window{{630, 780}, {1410, 1440}}}
	for i, want := range []int{0, 1, 1, 1, 1, 1, 0, 0} {
		if d.cell(600+30*i, false) != want {
			t.Fatal(i)
		}
	}
	if d.cell(1410, false) != 1 || d.cell(180, true) != -1 || (day{}).cell(0, false) != -1 {
		t.Fatal("boundary")
	}
}
func TestDisplay(t *testing.T) {
	c := newCanvas()
	v := view{now: time.Date(2026, 12, 16, 16, 47, 0, 0, kyiv), charge: "99%", notice: "Offline snapshot"}
	c.render(v)
	if err := json.Unmarshal([]byte(`{"dashboard":{"status":"online","windowEnd":1797432420,"battery":{"chargePercent":93,"voltageVolts":13.4,"currentAmps":-3.6,"forecast":{"seconds":79200,"targetPercent":10}},"bluetti":{"watts":527,"relayOn":true,"chargePhase":"charging"}},"heating":{"auto":true,"grid":1,"desired":22,"reading":{"room":20.4,"target":22,"state":"Heating"}},"schedule":{"today":{"date":"2026-12-16","status":"published","windows":[{"start":120,"end":360},{"start":630,"end":780},{"start":1140,"end":1380}]}},"weather":{"temp":-3,"low":-6,"high":0,"code":71}}`), &v.data); err != nil {
		t.Fatal(err)
	}
	c.render(v)
	if file := os.Getenv("HP_SAMPLE"); file != "" {
		b, err := os.ReadFile(file)
		if err != nil {
			t.Fatal(err)
		}
		v.data = snapshot{}
		if err = json.Unmarshal(b, &v.data); err != nil {
			t.Fatal(err)
		}
		v.now = time.Unix(v.data.Dashboard.WindowEnd, 0)
		v.charge = "—"
		c.render(v)
	}
	if path := os.Getenv("HP_PREVIEW"); path != "" {
		f, e := os.Create(path)
		if e != nil {
			t.Fatal(e)
		}
		defer f.Close()
		if e = png.Encode(f, c.Gray); e != nil {
			t.Fatal(e)
		}
	}
}

func TestSoftPalette(t *testing.T) {
	c := newCanvas()
	v := view{now: time.Date(2026, 12, 17, 8, 0, 0, 0, kyiv), notice: "Offline snapshot"}
	v.data.Schedule.Today = day{Date: "2026-12-17", Status: "published", Windows: []window{{0, 60}}}
	c.render(v)
	for pt, want := range map[image.Point]uint8{{54, 1115}: offTone, {75, 1115}: shade, {85, 1115}: offTone, {144, 1115}: paper, {51, 900}: 228, {36, 900}: edge, {36, 852}: paper} {
		if got := c.GrayAt(pt.X, pt.Y).Y; got != want {
			t.Errorf("pixel %v: got %d want %d", pt, got, want)
		}
	}
}
func TestDeviceCommands(t *testing.T) {
	var h heating
	const sample = `{"auto":true,"grid":1,"sync":"Synced","desired":20,"reading":{"manual":true,"target":20,"min":19.5,"max":21}}`
	if err := json.Unmarshal([]byte(sample), &h); err != nil {
		t.Fatal(err)
	}
	a := h.adjust(.5)
	if a == nil || a.Profile != "grid" || h.adjust(1) != nil {
		t.Fatal("step")
	}
	h.Pending = true
	if h.adjust(.5) != nil {
		t.Fatal("pending")
	}
	h.Pending = false
	*h.Reading.Min = 20
	if h.adjust(-.5) != nil {
		t.Fatal("min")
	}
	calls := 0
	client := api{&http.Client{Transport: transport(func(r *http.Request) (*http.Response, error) {
		calls++
		if r.Header.Get("Authorization") != "Bearer test" || r.Method == "POST" && r.Header.Get("Origin") != origin {
			t.Fatal("headers")
		}
		code := 200
		body := `{"relayOn":true}`
		if calls == 1 {
			code = 409
		} else if calls == 2 {
			body = strings.ReplaceAll(sample, "20", "20.5")
		}
		return &http.Response{StatusCode: code, Body: io.NopCloser(strings.NewReader(body))}, nil
	})}, "test"}
	if client.setHeating(*a) != "Changed · retry" || calls != 1 {
		t.Fatal("conflict")
	}
	if client.setHeating(*a) != "Target saved" {
		t.Fatal("target")
	}
	if client.setRelay(true) != "Outlet confirmed" || calls != 4 {
		t.Fatal("readback")
	}
	v := view{online: true, synced: time.Now().Add(-2 * time.Minute)}
	if v.enabled() {
		t.Fatal("stale")
	}
	v.synced = time.Now()
	v.data.Dashboard.HomeUnreachable = true
	if v.enabled() {
		t.Fatal("unreachable")
	}
	v.data.Dashboard.HomeUnreachable = false
	v.online = false
	if v.enabled() {
		t.Fatal("offline")
	}
}
