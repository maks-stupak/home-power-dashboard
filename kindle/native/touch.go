package main

import "image"

type axis struct{ Current, Low, High, Fuzz, Flat, Resolution int32 }

func (a axis) scale(v int32, n int) int {
	if a.High <= a.Low {
		return 0
	}
	v = max(a.Low, min(a.High, v))
	return int((int64(v) - int64(a.Low)) * int64(n-1) / (int64(a.High) - int64(a.Low)))
}

type contact struct {
	x, y                     int32
	slot                     int32
	haveX, haveY, down, sent bool
}

func (c *contact) event(kind, code uint16, v int32) bool {
	switch kind {
	case 3: // EV_ABS
		if code == 47 {
			c.slot = v
			return false
		}
		if c.slot != 0 {
			return false
		}
		switch code {
		case 57:
			c.down = v >= 0
			if !c.down {
				c.sent = false
			}
		case 53, 0:
			c.x = v
			c.haveX = true
		case 54, 1:
			c.y = v
			c.haveY = true
		}
	case 1:
		if code == 330 {
			c.down = v != 0
			if !c.down {
				c.sent = false
			}
		}
	case 0:
		if code == 3 {
			*c = contact{}
			return false
		}
		if code == 0 && c.down && !c.sent && c.haveX && c.haveY {
			c.sent = true
			return true
		}
	}
	return false
}
func (c contact) point(ax, ay axis, w, h int) image.Point {
	return image.Pt(ax.scale(c.x, w), ay.scale(c.y, h))
}
