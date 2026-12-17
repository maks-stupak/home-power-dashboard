package main

import (
	"testing"
	"time"
)

func TestSleepOwnership(t *testing.T) {
	for _, s := range []struct {
		initial            string
		marker, accept, ok bool
	}{{"1", true, true, false}, {"unavailable", true, true, false}, {"0", false, true, false}, {"0", true, false, false}, {"0", true, true, true}} {
		value := s.initial
		writes := 0
		prop := func(_ string, v ...string) string {
			if len(v) > 0 {
				writes++
				if s.accept {
					value = v[0]
				}
				return ""
			}
			return value
		}
		if acquireWake(prop, func() bool { return s.marker }) != s.ok {
			t.Fatal(s)
		}
		if (s.initial != "0" || !s.marker) && writes != 0 {
			t.Fatal("unexpected sleep setting change")
		}
	}
}
func TestIdleBoundary(t *testing.T) {
	if progress(idleTarget-time.Second) == progress(idleTarget) || progress(idleTarget) != progress(sessionLimit) {
		t.Fatal("incorrect cutoff")
	}
}
