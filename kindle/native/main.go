package main

import (
	"fmt"
	x "github.com/jezek/xgb/xproto"
	"image"
	"log"
	"os"
	"time"
)

func level() string {
	n := powerProp("battLevel")
	if n == "unavailable" {
		return "—"
	}
	return n + "%"
}
func run() error {
	p, input, err := openPanel()
	if err != nil {
		return err
	}
	defer p.close()

	svc := &sources{api: newAPI()}
	v := view{now: time.Now(), charge: level(), notice: "Offline snapshot", data: saved()}
	limit := time.NewTimer(5 * time.Minute)
	defer limit.Stop()
	next := time.NewTimer(time.Until(time.Now().Truncate(time.Minute).Add(time.Minute)))
	defer next.Stop()
	touches := make(chan image.Point, 4)
	var stop func()
	defer func() {
		if stop != nil {
			stop()
		}
	}()
	var last time.Time
	var count int
	changes := make(chan update, 1)
	feedbackTimer := time.NewTimer(time.Hour)
	feedbackTimer.Stop()
	defer feedbackTimer.Stop()
	start := func(force bool, action func() string) {
		if v.busy {
			return
		}
		v.busy = true
		v.confirm = false
		v.feedback = ""
		if action != nil {
			v.feedback = "Sending…"
		}
		if force {
			v.notice = "Updating…"
		}
		prev := v.data
		go func() {
			msg := ""
			if action != nil {
				msg = action()
			}
			r := svc.refresh(prev, force)
			r.feedback = msg
			changes <- r
		}()
	}
	start(true, nil)
	tap := func(pt image.Point) bool {
		if time.Since(last) < 350*time.Millisecond {
			return false
		}
		last = time.Now()
		if !v.awake {
			limit.Reset(5 * time.Minute)
		}
		switch {
		case pt.In(image.Rect(10, 1360, 223, 1448)):
			if v.busy && v.feedback != "" {
				return false
			}
			log.Print("Exit tapped")
			return true
		case pt.In(image.Rect(235, 1360, 648, 1448)) && !v.awake:
			if beginTrial() {
				v.awake = true
				_ = os.WriteFile(os.Getenv("HP_HEARTBEAT"), nil, 0600)
				limit.Stop()
				samplePower("start")
			} else {
				v.notice = "Wake lock unavailable"
			}
		case pt.In(image.Rect(801, 1360, 1072, 1448)):
			start(true, nil)
		case pt.In(image.Rect(690, 992, 1045, 1075)):
			v.tomorrow = pt.X >= 850
		case pt.In(image.Rect(560, 685, 1020, 785)) && v.enabled():
			step := 0.5
			if pt.X < 663 {
				step = -0.5
			} else if pt.X < 916 {
				return false
			}
			if change := v.data.Heating.adjust(step); change != nil {
				start(true, func() string { return svc.setHeating(*change) })
			}
		case pt.In(image.Rect(560, 506, 1020, 576)) && v.outletAvailable():
			on := !*v.data.Dashboard.Bluetti.RelayOn
			if !on && !v.confirm {
				v.confirm = true
				feedbackTimer.Reset(8 * time.Second)
			} else {
				start(true, func() string { return svc.setRelay(on) })
			}
		default:
			v.confirm = false
		}
		p.paint(v, false)
		return false
	}
	for {
		select {
		case <-feedbackTimer.C:
			v.confirm = false
			if !v.busy {
				v.feedback = ""
			}
			if stop != nil {
				p.paint(v, false)
			}
		case <-limit.C:
			if !v.awake {
				return nil
			}
		case r := <-changes:
			v.busy = false
			v.notice = r.status
			v.online = r.valid
			v.now = time.Now()
			if r.valid {
				v.data = r.data
				v.synced = v.now
			} else {
				v.data.Alert = ""
				v.data.Rooms = nil
			}
			v.feedback = r.feedback
			if r.feedback != "" {
				feedbackTimer.Reset(10 * time.Second)
			}
			if stop != nil {
				p.paint(v, false)
			}
		case <-next.C:
			v.now = time.Now()
			next.Reset(time.Until(v.now.Truncate(time.Minute).Add(time.Minute)))
			if v.awake {
				_ = os.WriteFile(os.Getenv("HP_HEARTBEAT"), nil, 0600)
			}
			count++
			if count%5 == 0 {
				v.charge = level()
			}
			if stop != nil {
				p.paint(v, false)
			}
			if svc.token != "" && time.Since(v.synced) > 12*time.Second {
				start(false, nil)
			}
		case pt := <-touches:
			if tap(pt) {
				return nil
			}
		case ev, ok := <-input:
			if !ok {
				return fmt.Errorf("display closed")
			}
			switch e := ev.(type) {
			case x.ExposeEvent:
				if e.Count == 0 {
					p.paint(v, true)
					if stop == nil {
						stop = listenTouch(p.width, p.height, touches)
						log.Print("Dashboard drawn")
					}
				}
			case x.UnmapNotifyEvent:
				return nil
			case x.ButtonPressEvent:
				if tap(image.Pt(int(e.EventX), int(e.EventY))) {
					return nil
				}
			}
		}
	}
}
func main() {
	if err := run(); err != nil {
		log.Print(err)
		os.Exit(1)
	}
}
