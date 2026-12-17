package main

import (
	"fmt"
	"time"
	_ "time/tzdata"
)

var kyiv = func() *time.Location {
	l, err := time.LoadLocation("Europe/Kyiv")
	if err != nil {
		panic(err)
	}
	return l
}()

type window struct{ Start, End int }
type day struct {
	Date, Status string
	Windows      []window
}
type schedule struct{ Today, Tomorrow day }
type battery struct {
	ChargePercent, VoltageVolts, CurrentAmps *float64
	Stale                                    bool
	Forecast                                 *struct{ Seconds, TargetPercent float64 }
}
type outlet struct {
	Watts       *float64
	RelayOn     *bool
	ChargePhase string
}
type dashboard struct {
	HomeUnreachable         bool
	BluettiControlEnabled   bool
	WindowEnd, OfflineSince int64
	Status                  string
	Battery                 *battery
	Bluetti                 *outlet
}
type heating struct {
	MeasuredAt int64
	Auto       *bool
	Pending    bool
	Sync       string
	Grid       *int
	Desired    *float64
	Reading    *struct {
		Room, Target, Min, Max *float64
		Manual                 bool
		State                  string
	}
}
type snapshot struct {
	Dashboard dashboard
	Heating   heating
	Schedule  schedule
	Weather   *weather
	Alert     string
	AlertAt   int64
	Rooms     []climate
}
type climate struct {
	Temperature, Humidity, Battery *float64
	Status                string
}
type weather struct{ Temp, Low, High, Code int }
type view struct {
	online, busy, confirm bool
	feedback              string
	synced                time.Time
	data                  snapshot
	now                   time.Time
	tomorrow              bool
	charge, notice        string
	awake                 bool
}

func hh(m int) string { return fmt.Sprintf("%02d:%02d", m/60, m%60) }
func (s schedule) forDate(t time.Time) day {
	for _, d := range []day{s.Today, s.Tomorrow} {
		if d.Date != t.Format("2006-01-02") {
			continue
		}
		end := 0
		for _, w := range d.Windows {
			if w.Start < end || w.End <= w.Start || w.End > 1440 {
				return day{}
			}
			end = w.End
		}
		return d
	}
	return day{}
}
func (d day) cell(m int, dst bool) int {
	if d.Status != "published" || dst && m >= 180 && m < 240 {
		return -1
	}
	n := 0
	for _, w := range d.Windows {
		n += max(0, min(m+30, w.End)-max(m, w.Start))
	}
	if n == 30 {
		return 1
	}
	if n != 0 {
		return -1
	}
	return 0
}
func reading(v *float64, format string) string {
	if v == nil {
		return "—"
	}
	return fmt.Sprintf(format, *v)
}
