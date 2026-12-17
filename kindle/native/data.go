package main

import (
	"bytes"
	"encoding/hex"
	"encoding/json"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

type update struct {
	data     snapshot
	status   string
	valid    bool
	feedback string
}
type api struct {
	client *http.Client
	token  string
}

func config(name string) string { return filepath.Join(os.Getenv("HP_DATA"), name) }
func newAPI() api {
	b, _ := os.ReadFile(config("device.token"))
	token := strings.TrimSpace(string(b))
	if _, e := hex.DecodeString(token); e != nil || len(token) != 64 {
		token = ""
	}
	return api{&http.Client{Timeout: 10 * time.Second, CheckRedirect: func(_ *http.Request, _ []*http.Request) error { return http.ErrUseLastResponse }}, token}
}
func saved() snapshot {
	var s snapshot
	b, err := os.ReadFile(config("snapshot.json"))
	if err != nil || json.Unmarshal(b, &s) != nil || s.Dashboard.WindowEnd <= 0 {
		return snapshot{}
	}
	return s
}
func (a api) request(path string, body, out any) int {
	if a.token == "" {
		return 401
	}
	method := "GET"
	var input io.Reader
	if body != nil {
		method = "POST"
		b, e := json.Marshal(body)
		if e != nil {
			return 0
		}
		input = bytes.NewReader(b)
	}
	req, e := http.NewRequest(method, origin+"/app/api/"+path, input)
	if e != nil {
		return 0
	}
	req.Header.Set("Authorization", "Bearer "+a.token)
	if body != nil {
		req.Header.Set("Origin", origin)
		req.Header.Set("Content-Type", "application/json")
	}
	res, e := a.client.Do(req)
	if e != nil {
		return 0
	}
	defer res.Body.Close()
	if res.StatusCode == 200 && out != nil {
		if json.NewDecoder(io.LimitReader(res.Body, 1<<20)).Decode(out) != nil {
			return 0
		}
	}
	return res.StatusCode
}

type sources struct {
	api
	heatAt, weatherAt, planAt time.Time
}

func (c *sources) refresh(prev snapshot, force bool) update {
	if c.token == "" {
		return update{status: "Device not linked"}
	}
	now := time.Now()
	var wg sync.WaitGroup
	run := func(fn func()) { wg.Add(1); go func() { defer wg.Done(); fn() }() }
	var d dashboard
	var code int
	run(func() { code = c.request("dashboard?dtek=0&history=0", nil, &d) })
	run(func() {
		var r struct {
			At    int64
			Value string
		}
		prev.Alert = "unknown"
		prev.AlertAt = 0
		if c.request("kindle/alerts", nil, &r) == 200 {
			prev.Alert = r.Value
			prev.AlertAt = r.At
		}
	})
	run(func() {
		var r []climate
		if c.request("kindle/rooms", nil, &r) == 200 && len(r) >= 2 {
			prev.Rooms = r
		} else {
			prev.Rooms = nil
		}
	})
	heatInterval := 5 * time.Minute
	if prev.Heating.MeasuredAt > 0 {
		heatInterval = 50 * time.Second
	}
	if force || now.Sub(c.heatAt) >= heatInterval {
		run(func() {
			var h heating
			prev.Heating = heating{}
			if c.request("heating", nil, &h) == 200 {
				prev.Heating = h
				c.heatAt = now
			} else {
				c.heatAt = time.Time{}
			}
		})
	}
	if force || now.Sub(c.planAt) >= 15*time.Minute || prev.Schedule.Today.Date != now.In(kyiv).Format("2006-01-02") {
		run(func() {
			var s schedule
			prev.Schedule = schedule{}
			if c.request("dtek-schedule", nil, &s) == 200 {
				prev.Schedule = s
				c.planAt = now
			} else {
				c.planAt = time.Time{}
			}
		})
	}
	if force || now.Sub(c.weatherAt) >= 12*time.Minute {
		run(func() {
			var r struct {
				At    int64
				Value *weather
			}
			prev.Weather = nil
			if c.request("kindle/weather", nil, &r) == 200 && r.Value != nil && r.At > 0 && time.Since(time.UnixMilli(r.At)) < 30*time.Minute {
				prev.Weather = r.Value
				c.weatherAt = now
			} else {
				c.weatherAt = time.Time{}
			}
		})
	}
	wg.Wait()
	if code != 200 || d.WindowEnd <= 0 || (d.Status != "online" && d.Status != "offline" && d.Status != "unknown") {
		c.heatAt, c.planAt, c.weatherAt = time.Time{}, time.Time{}, time.Time{}
		if code == 401 {
			return update{status: "Access denied"}
		}
		return update{status: "Offline · Stale"}
	}
	prev.Dashboard = d
	return update{data: prev, status: "Connected", valid: true}
}
