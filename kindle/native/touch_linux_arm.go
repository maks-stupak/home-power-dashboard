//go:build linux && arm

package main

import (
	"encoding/binary"
	"image"
	"io"
	"log"
	"os"
	"path/filepath"
	"syscall"
	"unsafe"
)

func absAxis(f *os.File, code uintptr) (axis, bool) {
	var a axis
	_, _, e := syscall.Syscall(syscall.SYS_IOCTL, f.Fd(), 0x80184540+code, uintptr(unsafe.Pointer(&a)))
	return a, e == 0 && a.High > a.Low
}
func listenTouch(w, h int, events chan<- image.Point) func() {
	paths, _ := filepath.Glob("/dev/input/event*")
	for _, path := range paths {
		f, err := os.Open(path)
		if err != nil {
			continue
		}
		ax, xOK := absAxis(f, 53)
		ay, yOK := absAxis(f, 54)
		if !xOK || !yOK {
			f.Close()
			continue
		}
		log.Printf("MT device %s ranges %d..%d %d..%d", filepath.Base(path), ax.Low, ax.High, ay.Low, ay.High)
		go func() {
			var c contact
			var record [16]byte // armv7 struct input_event
			for {
				if _, err := io.ReadFull(f, record[:]); err != nil {
					return
				}
				if c.event(binary.LittleEndian.Uint16(record[8:]), binary.LittleEndian.Uint16(record[10:]), int32(binary.LittleEndian.Uint32(record[12:]))) {
					events <- c.point(ax, ay, w, h)
				}
			}
		}()
		return func() { f.Close() }
	}
	log.Print("No multitouch axes; using X button events")
	return func() {}
}
