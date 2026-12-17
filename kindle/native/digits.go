package main

import (
	_ "embed"
	"golang.org/x/image/font"
	"golang.org/x/image/font/opentype"
	"golang.org/x/image/math/fixed"
	"image"
)

//go:embed digits/Regular.ttf
var regularNumbers []byte

//go:embed digits/Bold.ttf
var boldNumbers []byte

type numberFace struct {
	font.Face
	digits font.Face
}

func (f numberFace) face(r rune) font.Face {
	if '0' <= r && r <= '9' {
		return f.digits
	}
	return f.Face
}
func (f numberFace) Glyph(p fixed.Point26_6, r rune) (image.Rectangle, image.Image, image.Point, fixed.Int26_6, bool) {
	return f.face(r).Glyph(p, r)
}
func (f numberFace) GlyphAdvance(r rune) (fixed.Int26_6, bool) { return f.face(r).GlyphAdvance(r) }
func (f numberFace) GlyphBounds(r rune) (fixed.Rectangle26_6, fixed.Int26_6, bool) {
	return f.face(r).GlyphBounds(r)
}
func (f numberFace) Kern(a, b rune) fixed.Int26_6 {
	if f.face(a) != f.face(b) {
		return 0
	}
	return f.face(a).Kern(a, b)
}
func (f numberFace) Close() error { f.digits.Close(); return f.Face.Close() }
func parseDigits(data []byte) *opentype.Font {
	f, err := opentype.Parse(data)
	if err != nil {
		panic(err)
	}
	return f
}
