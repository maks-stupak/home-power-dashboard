package main

import (
	"image/color"
	"math"
)

const (
	paper   = 255
	title   = 51
	body    = 68
	muted   = 85
	edge    = 153
	shade   = 221
	offTone = 119
)

func (c *canvas) round(x, y, w, h, r int, tone uint8) {
	r = min(r, w/2, h/2)
	if w <= 0 || h <= 0 {
		return
	}
	c.box(x, y+r, w, h-2*r, tone)
	for i := 0; i < r; i++ {
		dy := float64(r-i) - .5
		cut := float64(r) - math.Sqrt(float64(r*r)-dy*dy)
		n := int(cut)
		for _, row := range []int{y + i, y + h - i - 1} {
			c.box(x+n+1, row, w-2*n-2, 1, tone)
			for _, col := range []int{x + n, x + w - n - 1} {
				a := cut - float64(n)
				c.SetGray(col, row, color.Gray{Y: uint8(float64(c.GrayAt(col, row).Y)*a + float64(tone)*(1-a))})
			}
		}
	}
}
func (c *canvas) card(x, y, w, h, r int, border, bg uint8) {
	c.round(x, y, w, h, r, border)
	c.round(x+2, y+2, w-4, h-4, r-2, bg)
}
func (c *canvas) stroke(x, y int, tone uint8, coords ...int) {
	for i := 2; i < len(coords); i += 2 {
		a, b := coords[i-2], coords[i-1]
		dx, dy := coords[i]-a, coords[i+1]-b
		n := max(abs(dx), abs(dy), 1)
		for j := 0; j <= n; j++ {
			c.box(x+a+j*dx/n-1, y+b+j*dy/n-1, 3, 3, tone)
		}
	}
}
func (c *canvas) symbol(name string, x, y int) {
	line := func(points ...int) { c.stroke(x, y, body, points...) }
	switch name {
	case "alert":
		line(1, 8, 18, 1, 35, 8, 35, 20, 32, 28, 26, 34, 18, 39, 10, 34, 4, 28, 1, 20, 1, 8)
		c.label(x+3, y+28, 31, -25, body, 1, "?")
	case "grid":
		line(22, 1, 3, 25, 17, 25, 13, 42, 36, 15, 21, 15, 22, 1)
	case "ups":
		c.card(x, y+4, 30, 20, 4, body, paper)
		c.box(x+31, y+10, 3, 8, body)
		c.box(x+5, y+9, 18, 10, muted)
	case "plug":
		line(7, 0, 7, 9)
		line(21, 0, 21, 9)
		line(1, 9, 27, 9, 26, 17, 22, 22, 16, 24, 12, 24, 6, 22, 2, 17, 1, 9)
		line(14, 24, 14, 30)
	case "heat":
		c.card(x+9, y, 11, 26, 5, body, paper)
		c.round(x+5, y+15, 19, 19, 9, body)
		c.round(x+8, y+18, 13, 13, 6, paper)
		c.box(x+13, y+8, 3, 18, body)
	case "home":
		line(0, 14, 15, 1, 30, 14)
		line(4, 12, 4, 28, 12, 28, 12, 19, 18, 19, 18, 28, 26, 28, 26, 12)
	case "time":
		c.card(x, y, 30, 30, 15, body, paper)
		line(15, 7, 15, 16, 21, 19)
	}
}
func (c *canvas) btn(x, y, w, h int, s string, active bool) {
	if active {
		c.card(x, y, w, h, 13, muted, shade)
	} else {
		c.card(x, y, w, h, 13, edge, paper)
	}
	c.label(x+6, y+h/2+8, w-12, -23, body, 1, s)
}
