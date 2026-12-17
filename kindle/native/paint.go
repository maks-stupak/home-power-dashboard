package main

import (
	"fmt"
	"golang.org/x/image/font"
	"golang.org/x/image/font/gofont/gobold"
	"golang.org/x/image/font/gofont/goregular"
	"golang.org/x/image/font/opentype"
	"golang.org/x/image/math/fixed"
	"image"
	"image/color"
	"image/draw"
	"math"
	"strings"
	"time"
)

type canvas struct {
	*image.Gray
	fonts                 map[int]font.Face
	regular, bold         *opentype.Font
	numbers, heavyNumbers *opentype.Font
}

func newCanvas() *canvas {
	r, _ := opentype.Parse(goregular.TTF)
	b, _ := opentype.Parse(gobold.TTF)
	return &canvas{image.NewGray(image.Rect(0, 0, 1072, 1448)), make(map[int]font.Face), r, b, parseDigits(regularNumbers), parseDigits(boldNumbers)}
}
func ink(v uint8) *image.Uniform { return image.NewUniform(color.Gray{Y: v}) }
func (c *canvas) box(x, y, w, h int, v uint8) {
	draw.Draw(c.Gray, image.Rect(x, y, x+w, y+h), ink(v), image.Point{}, draw.Src)
}

func (c *canvas) label(x, y, w, size int, v uint8, align int, s string) {
	f := c.fonts[size]
	if f == nil {
		src, nums := c.regular, c.numbers
		if size < 0 {
			src, nums = c.bold, c.heavyNumbers
		}
		opts := opentype.FaceOptions{Size: math.Abs(float64(size)), DPI: 72, Hinting: font.HintingFull}
		body, _ := opentype.NewFace(src, &opts)
		numeric, _ := opentype.NewFace(nums, &opts)
		f = numberFace{body, numeric}
		c.fonts[size] = f
	}
	width := font.MeasureString(f, s).Ceil()
	if width > w && abs(size) > 17 {
		if size < 0 {
			size++
		} else {
			size--
		}
		c.label(x, y, w, size, v, align, s)
		return
	}
	d := font.Drawer{Dst: c.Gray.SubImage(image.Rect(x, 0, x+w, 1448)).(draw.Image), Src: ink(v), Face: f, Dot: fixed.P(x+(w-width)*align/2, y)}
	d.DrawString(s)
}
func abs(v int) int {
	if v < 0 {
		return -v
	}
	return v
}

func (c *canvas) render(v view) {
	c.box(0, 0, 1072, 1448, 255)
	c.drawHeader(v)
	c.drawAlert(v)
	c.drawGrid(v)
	c.drawPower(v)
	c.drawHeating(v)
	c.drawClimate(v)
	c.drawSchedule(v, v.now.In(kyiv))
	c.drawFooter(v)
}

func (c *canvas) drawHeader(v view) {
	l := c.label
	t := v.now.In(kyiv)
	l(36, 44, 410, -25, 57, 0, "H O M E   P O W E R")
	notice := v.notice
	if notice == "Offline snapshot" {
		notice = "Saved data"
	}
	l(530, 44, 506, 23, muted, 2, notice+"   ·   Kindle "+v.charge)
	l(33, 137, 480, -101, title, 0, t.Format("15:04"))
	l(36, 180, 550, 23, muted, 0, strings.ToUpper(t.Format("Monday · 02 Jan")))
	if w := v.data.Weather; w != nil {
		desc := "Cloudy"
		switch {
		case w.Code == 0:
			desc = "Clear"
		case w.Code >= 95:
			desc = "Storm"
		case w.Code >= 71 && w.Code <= 77 || w.Code >= 85:
			desc = "Snow"
		case w.Code >= 51:
			desc = "Rain"
		case w.Code >= 45:
			desc = "Fog"
		}
		l(640, 114, 396, -61, title, 2, fmt.Sprintf("%d°C", w.Temp))
		l(600, 148, 436, 22, 70, 2, cityLabel+" · "+desc)
		l(600, 180, 436, 22, 70, 2, fmt.Sprintf("Low %d° / High %d°", w.Low, w.High))
	} else {
		l(610, 125, 426, 24, 75, 2, cityLabel+" · Weather unavailable")
	}
}

func (c *canvas) drawAlert(v view) {
	l := c.label

	age := v.now.Sub(time.UnixMilli(v.data.AlertAt))
	alert := "Status unavailable"
	if v.online && age >= -time.Minute && age < 105*time.Second {
		if v.data.Alert == "active" {
			alert = "AIR RAID ALERT"
		} else if v.data.Alert == "clear" {
			alert = "No active alert"
		}
	}
	if alert == "AIR RAID ALERT" {
		c.round(36, 201, 1000, 76, 16, 32)
		l(60, 249, 700, -32, paper, 0, alert)
		l(823, 248, 190, 24, paper, 2, cityLabel)
	} else {
		c.card(36, 201, 1000, 76, 16, edge, shade)
		c.symbol("alert", 59, 219)
		l(116, 249, 725, -30, title, 0, "Air raid alert")
		l(327, 249, 483, 27, body, 0, alert)
		l(823, 248, 190, 24, body, 2, cityLabel)
	}
}

func (c *canvas) drawGrid(v view) {
	l := c.label
	d := v.data.Dashboard
	state := d.Status
	if state != "online" && state != "offline" {
		state = "unknown"
	}
	c.symbol("grid", 54, 295)
	l(110, 332, 490, -41, title, 0, "Grid "+state)
	if d.HomeUnreachable {
		l(610, 328, 404, 25, muted, 2, "Home unreachable")
	} else if d.OfflineSince > 0 && d.WindowEnd >= d.OfflineSince && state == "offline" {
		l(610, 328, 404, 25, muted, 2, fmt.Sprintf("Offline for %d min", (d.WindowEnd-d.OfflineSince)/60))
	}
}

func (c *canvas) drawPower(v view) {
	l := c.label
	d := v.data.Dashboard
	c.card(36, 357, 492, 222, 18, edge, paper)
	c.card(544, 357, 492, 222, 18, edge, paper)
	c.symbol("ups", 60, 376)
	c.symbol("plug", 569, 375)
	l(107, 401, 390, -29, title, 0, "Home UPS")
	l(610, 401, 405, -29, title, 0, "Bluetti AC200P")
	b := d.Battery
	c.round(60, 482, 444, 12, 6, shade)
	if b != nil && !b.Stale && b.ChargePercent != nil && *b.ChargePercent >= 0 && *b.ChargePercent <= 100 {
		l(60, 468, 444, -64, title, 0, reading(b.ChargePercent, "%.0f%%"))
		c.round(60, 482, int(4.44**b.ChargePercent), 12, 6, 102)
		if b.VoltageVolts != nil && b.CurrentAmps != nil {
			a := *b.CurrentAmps
			dir := "idle"
			if a < 0 {
				dir = "out"
			} else if a > 0 {
				dir = "in"
			}
			l(60, 528, 444, 24, muted, 0, fmt.Sprintf("%.1f V  ·  %.0f W %s", *b.VoltageVolts, math.Abs(a**b.VoltageVolts), dir))
			if b.Forecast != nil && a < 0 {
				l(60, 561, 444, -23, body, 0, fmt.Sprintf("~%.1f h to %.0f%%", b.Forecast.Seconds/3600, b.Forecast.TargetPercent))
			}
		}
	} else {
		l(60, 465, 445, -42, muted, 0, "—%")
		l(60, 535, 445, 23, 75, 0, "No fresh reading")
	}
	u := d.Bluetti
	phase := "Outlet status unknown"
	if u != nil && u.RelayOn != nil {
		switch {
		case !*u.RelayOn:
			phase = "Outlet off"
		case u.ChargePhase == "charging" || u.ChargePhase == "finishing":
			phase = "Charging"
		default:
			phase = "Idle"
		}
	}
	if u != nil && u.Watts != nil {
		l(568, 468, 443, -64, title, 0, reading(u.Watts, "%.0f W"))
		l(568, 502, 443, 23, muted, 0, phase)
	} else {
		if u != nil && u.RelayOn != nil {
			l(568, 473, 442, -36, body, 0, phase)
			l(568, 502, 442, 22, muted, 0, "No power reading")
		} else {
			l(568, 473, 442, -36, body, 0, "No reading")
			l(568, 517, 442, 24, muted, 0, "Outlet status unknown")
		}
	}
	if v.outletAvailable() {
		label := "Turn on"
		if *u.RelayOn {
			label = "Turn off"
		}
		if v.confirm {
			label = "Confirm outlet off"
		}
		c.btn(568, 513, 444, 54, label, v.confirm)
	}
}

func (c *canvas) drawHeating(v view) {
	l := c.label

	c.card(36, 596, 1000, 193, 18, edge, paper)
	c.symbol("heat", 59, 611)
	l(102, 639, 295, -29, title, 0, "Heating")
	h := v.data.Heating
	mode, room, target, heat := "—", "—", "—", "Unknown"
	if r := h.Reading; r != nil {
		room = reading(r.Room, "%.1f°")
		heat = r.State
		mode = "MANUAL"
		target = reading(r.Target, "%.1f°")
		if h.Auto != nil && *h.Auto {
			mode = "AUTO / ?"
			target = reading(h.Desired, "%.1f°")
			if h.Grid != nil {
				if *h.Grid == 1 {
					mode = "AUTO / GRID"
				} else if *h.Grid == 0 {
					mode = "AUTO / ECO"
				}
			}
		}
	}
	l(553, 638, 459, -23, muted, 2, mode)
	c.box(535, 655, 2, 111, shade)
	l(60, 680, 448, 24, muted, 0, heatedRoom)
	l(568, 680, 440, 24, muted, 0, "Target temperature")
	l(60, 748, 190, -60, title, 0, room)
	l(568, 748, 400, -60, title, 0, target)
	l(255, 743, 242, 23, muted, 0, heat)
}

func (c *canvas) drawClimate(v view) {
	l := c.label

	c.symbol("home", 39, 809)
	l(84, 835, 500, -29, title, 0, "Indoor climate")
	for i, name := range roomLabels {
		x := 36 + i*508
		c.card(x, 852, 492, 129, 17, edge, 228)
		l(x+24, 889, 444, -24, body, 0, name)
		r := climate{Status: "Sensor pending"}
		if len(v.data.Rooms) > i {
			r = v.data.Rooms[i]
		} else if v.online {
			r.Status = "Unavailable"
		}
		l(x+24, 933, 444, -38, body, 0, reading(r.Temperature, "%.1f")+"°")
		l(x+24, 931, 444, 26, body, 2, reading(r.Humidity, "%.0f")+"%")
		status := r.Status
		if r.Battery != nil {
			status += " · Battery " + reading(r.Battery, "%.0f") + "%"
		}
		l(x+24, 964, 444, 22, body, 0, status)
	}
}

func (c *canvas) drawFooter(v view) {
	l := c.label
	d := v.data.Dashboard
	c.box(36, 1356, 1000, 2, edge)
	c.btn(36, 1373, 185, 60, "Exit", false)
	caption := "Stay awake"
	if v.awake {
		caption = "Awake · Exit to stop"
	}
	c.btn(243, 1373, 405, 60, caption, v.awake)
	label := "Refresh"
	if v.busy {
		label = "Updating…"
	}
	c.btn(821, 1373, 215, 60, label, v.busy)
	stamp := "—"
	if d.WindowEnd > 0 {
		stamp = time.Unix(d.WindowEnd, 0).In(kyiv).Format("15:04")
	}
	prefix := "Saved"
	if !v.synced.IsZero() {
		prefix = "Synced"
	}
	if !v.online && d.WindowEnd > 0 && v.now.Unix() >= d.WindowEnd {
		age := (v.now.Unix() - d.WindowEnd) / 60
		prefix = fmt.Sprintf("%d min ago", age)
		if age >= 60 {
			prefix = fmt.Sprintf("%d h ago", age/60)
		}
	}
	l(654, 1395, 161, 19, muted, 1, prefix)
	l(654, 1424, 161, -23, body, 1, stamp)
	if v.feedback != "" {
		c.round(509, 12, 534, 47, 10, shade)
		l(519, 44, 514, -23, title, 1, v.feedback)
	}

}

func (c *canvas) drawSchedule(v view, t time.Time) {
	l := c.label
	c.symbol("time", 39, 1018)
	l(84, 1043, 550, -29, title, 0, "Planned outages")
	c.btn(708, 1004, 138, 60, "Today", !v.tomorrow)
	c.btn(856, 1004, 180, 60, "Tomorrow", v.tomorrow)
	if v.tomorrow {
		t = t.AddDate(0, 0, 1)
	}
	d := v.data.Schedule.forDate(t)
	midnight := time.Date(t.Year(), t.Month(), t.Day(), 0, 0, 0, 0, kyiv)
	dst := midnight.AddDate(0, 0, 1).Sub(midnight) != 24*time.Hour
	for h := 0; h < 24; h++ {
		x, y := 39+83*(h%12), 1101+94*(h/12)
		l(x, y-4, 74, -21, body, 1, fmt.Sprintf("%02d", h))
		c.round(x, y, 74, 36, 5, edge)
		for j := 0; j < 2; j++ {
			xx := x + 2 + 36*j
			state := d.cell(h*60+j*30, dst)
			tone := uint8(255)
			if state == 1 {
				tone = offTone
			}
			c.round(xx, y+2, 34, 32, 3, tone)
			if state < 0 {
				for a := 0; a < 34; a++ {
					for b := (a + 2) % 9; b < 31; b += 9 {
						c.box(xx+a, y+2+b, 1, 2, offTone)
					}
				}
			}
		}
		if d.cell(h*60, dst) == 1 && d.cell(h*60+30, dst) == 1 {
			c.box(x+36, y+2, 2, 32, shade)
		}
		if !v.tomorrow && h == t.Hour() {
			mx := x + 2 + t.Minute()*70/60
			c.box(mx-4, y, 9, 39, 255)
			c.box(mx-2, y, 5, 39, title)
			tx := max(36, min(946, mx-45))
			c.round(tx, y+39, 90, 25, 6, shade)
			l(tx, y+59, 90, -19, title, 1, t.Format("15:04"))
		}
	}
	msg := "Schedule unavailable"
	if d.Status == "published" {
		msg = "No planned outages"
		var intervals []string
		for _, w := range d.Windows {
			intervals = append(intervals, hh(w.Start)+"–"+hh(w.End))
		}
		if len(intervals) > 0 {
			msg = strings.Join(intervals, "    ")
		}
	}
	if dst {
		msg = "DST · 03 uncertain   " + msg
	}
	l(36, 1298, 1000, -24, body, 0, msg)
	for i, word := range []string{"Off", "On", "Unknown"} {
		x := 36 + i*105
		c.card(x, 1318, 23, 23, 4, edge, paper)
		if i == 0 {
			c.round(x, 1318, 23, 23, 4, offTone)
		}
		if i == 2 {
			for j := 0; j < 18; j++ {
				for k := j % 7; k < 18; k += 7 {
					c.box(x+2+j, 1320+k, 1, 2, offTone)
				}
			}
		}
		l(x+32, 1338, 142, 21, body, 0, word)
	}
	l(600, 1338, 436, 21, muted, 2, "1 cell = 30 min   ·   2 = 1 h")
}
