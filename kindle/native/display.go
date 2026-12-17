package main

import (
	"bytes"
	"fmt"
	"github.com/jezek/xgb"
	x "github.com/jezek/xgb/xproto"
	"image"
	"log"
)

type panel struct {
	conn          *xgb.Conn
	win           x.Window
	gc            x.Gcontext
	screen        *x.ScreenInfo
	width, height int
	display       *canvas
	previous      []byte
	done          chan struct{}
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
func openPanel() (*panel, <-chan xgb.Event, error) {
	c, err := xgb.NewConn()
	if err != nil {
		return nil, nil, err
	}
	ready := false
	defer func() {
		if !ready {
			c.Close()
		}
	}()
	s := x.Setup(c).DefaultScreen(c)
	if s.RootDepth != 8 || s.WidthInPixels != 1072 || s.HeightInPixels != 1448 {
		return nil, nil, fmt.Errorf("PW4 portrait required")
	}
	id, err := x.NewWindowId(c)
	if err != nil {
		return nil, nil, err
	}
	gc, err := x.NewGcontextId(c)
	if err != nil {
		return nil, nil, err
	}
	p := panel{conn: c, win: id, gc: gc, screen: s, width: int(s.WidthInPixels), height: int(s.HeightInPixels), done: make(chan struct{})}
	log.Printf("screen %dx%d depth %d", p.width, p.height, s.RootDepth)
	events := uint32(x.EventMaskButtonPress | x.EventMaskExposure | x.EventMaskButtonRelease | x.EventMaskStructureNotify)
	if err = x.CreateWindowChecked(c, s.RootDepth, id, s.Root, 0, 0, s.WidthInPixels, s.HeightInPixels, 0, x.WindowClassInputOutput, s.RootVisual, x.CwBackPixel|x.CwEventMask, []uint32{s.WhitePixel, events}).Check(); err != nil {
		return nil, nil, err
	}
	title := []byte("L:A_N:application_PC:N_O:U_ID:local.homepower.probe")
	x.ChangeProperty(c, x.PropModeReplace, id, x.AtomWmName, x.AtomString, 8, uint32(len(title)), title)
	if err = x.CreateGCChecked(c, gc, x.Drawable(id), 0, nil).Check(); err != nil {
		return nil, nil, err
	}
	if err = x.MapWindowChecked(c, id).Check(); err != nil {
		return nil, nil, err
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
			select {
			case input <- event:
			case <-p.done:
				return
			}
		}
	}()
	p.display = newCanvas()
	p.previous = make([]byte, 1072*1448)
	ready = true
	return &p, input, nil
}

func (p *panel) close() { close(p.done); x.DestroyWindow(p.conn, p.win); p.conn.Close() }
