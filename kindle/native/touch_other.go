//go:build !linux || !arm

package main

import "image"

func listenTouch(w, h int, events chan<- image.Point) func() { return func() {} }
