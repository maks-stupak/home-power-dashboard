package main

import (
	"image"
	"testing"
)

func TestButtons(t *testing.T) {
	for _, size := range []image.Point{{X: 1072, Y: 1448}, {X: 1448, Y: 1072}} {
		p := panel{width: size.X, height: size.Y}
		tap, awake, exit := p.button(36), p.button(53), p.button(72)
		if tap.Overlaps(awake) || awake.Overlaps(exit) || !exit.In(image.Rectangle{Max: size}) || tap.Dy() < 100 {
			t.Fatal("invalid touch layout")
		}
		if !image.Pt(size.X/2, size.Y*78/100).In(exit) {
			t.Fatal("exit unreachable")
		}
	}
}
func TestRepeatedTouch(t *testing.T) {
	var c contact
	for i := 0; i < 2; i++ {
		c.event(3, 57, int32(i))
		if i == 0 {
			c.event(3, 53, 500)
			c.event(3, 54, 780)
		}
		if !c.event(0, 0, 0) || c.event(0, 0, 0) {
			t.Fatal("expected one event per press")
		}
		point := c.point(axis{High: 1000}, axis{High: 1000}, 1072, 1448)
		if !point.In((&panel{width: 1072, height: 1448}).button(72)) {
			t.Fatal("exit calibration")
		}
		c.event(3, 57, -1)
		c.event(0, 0, 0)
	}
}
func TestLegacyAndDroppedFrames(t *testing.T) {
	var c contact
	c.event(1, 330, 1)
	c.event(3, 0, 50)
	c.event(3, 1, 100)
	if !c.event(0, 0, 0) {
		t.Fatal("legacy")
	}
	c.event(0, 3, 0)
	c.event(1, 330, 1)
	if c.event(0, 0, 0) {
		t.Fatal("stale coordinates")
	}
}
