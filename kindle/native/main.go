package main

import (
	"bytes"
	"fmt"
	"github.com/jezek/xgb"
	x "github.com/jezek/xgb/xproto"
	"image"
	"log"
	"os"
	"time"
)

type panel struct {
	conn          *xgb.Conn
	win           x.Window
	gc            x.Gcontext
	screen        *x.ScreenInfo
	width, height int
	display       *canvas
	previous      []byte
}

func (p *panel) button(row int) image.Rectangle {
	return image.Rect(p.width/12, p.height*row/100, p.width-p.width/12, p.height*(row+12)/100)
}
func (p *panel) paint(v view, full bool) {
	p.display.render(v)
	pix := p.display.Pix
	if p.screen.WhitePixel == 0 {
		for i := range pix {
			pix[i] = 255 - pix[i]
		}
	}
	for y := 0; y < 1448; y += 32 {
		h := min(32, 1448-y)
		a, b := y*1072, (y+h)*1072
		if !full && bytes.Equal(p.previous[a:b], pix[a:b]) {
			continue
		}
		left, right := 0, 1072
		if !full {
			left, right = 1072, 0
			for j := a; j < b; j += 1072 {
				if bytes.Equal(p.previous[j:j+1072], pix[j:j+1072]) {
					continue
				}
				for i := 0; i < 1072; i += 4 {
					if !bytes.Equal(p.previous[j+i:j+i+4], pix[j+i:j+i+4]) {
						left = min(left, i)
						right = max(right, i+4)
					}
				}
			}
		}
		buf := make([]byte, 0, h*(right-left))
		for j := a; j < b; j += 1072 {
			buf = append(buf, pix[j+left:j+right]...)
		}
		x.PutImage(p.conn, x.ImageFormatZPixmap, x.Drawable(p.win), p.gc, uint16(right-left), uint16(h), int16(left), int16(y), 0, 8, buf)
		copy(p.previous[a:b], pix[a:b])
	}
	p.conn.Sync()
}
func level() string {
	n := powerProp("battLevel")
	if n == "unavailable" {
		return "—"
	}
	return n + "%"
}
func run() error {
	c, err := xgb.NewConn()
	if err != nil {
		return err
	}
	defer c.Close()
	s := x.Setup(c).DefaultScreen(c)
	if s.RootDepth != 8 || s.WidthInPixels != 1072 || s.HeightInPixels != 1448 {
		return fmt.Errorf("PW4 portrait required")
	}
	id, err := x.NewWindowId(c)
	if err != nil {
		return err
	}
	gc, err := x.NewGcontextId(c)
	if err != nil {
		return err
	}
	p := panel{conn: c, win: id, gc: gc, screen: s, width: int(s.WidthInPixels), height: int(s.HeightInPixels)}
	log.Printf("screen %dx%d depth %d", p.width, p.height, s.RootDepth)
	events := uint32(x.EventMaskButtonPress | x.EventMaskExposure | x.EventMaskButtonRelease | x.EventMaskStructureNotify)
	if err = x.CreateWindowChecked(c, s.RootDepth, id, s.Root, 0, 0, s.WidthInPixels, s.HeightInPixels, 0, x.WindowClassInputOutput, s.RootVisual, x.CwBackPixel|x.CwEventMask, []uint32{s.WhitePixel, events}).Check(); err != nil {
		return err
	}
	defer x.DestroyWindow(c, id)
	title := []byte("L:A_N:application_PC:N_O:U_ID:local.homepower.probe")
	x.ChangeProperty(c, x.PropModeReplace, id, x.AtomWmName, x.AtomString, 8, uint32(len(title)), title)
	if err = x.CreateGCChecked(c, gc, x.Drawable(id), 0, nil).Check(); err != nil {
		return err
	}
	if err = x.MapWindowChecked(c, id).Check(); err != nil {
		return err
	}
	c.Sync()
	input := make(chan xgb.Event, 16)
	go func() {
		defer close(input)
		for {
			event, e := c.WaitForEvent()
			if e != nil || event == nil {
				return
			}
			input <- event
		}
	}()

	svc := &sources{api: newAPI()}
	v := view{now: time.Now(), charge: level(), notice: "Offline snapshot", data: saved()}
	p.display = newCanvas()
	p.previous = make([]byte, 1072*1448)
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
