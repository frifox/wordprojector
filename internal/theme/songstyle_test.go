package theme

import "testing"

func TestSongWith(t *testing.T) {
	base := Default().Song
	got := base.With([]byte(`{"textFont":{"pointSize":40},"textColor":"#ff0000","showEnding":false,"alignH":0,"useShadow":false}`))
	want := base
	want.TextFont.PointSize, want.TextColor, want.ShowEnding, want.AlignH = 40, "#ff0000", false, 0
	if got.TextFont.Family != want.TextFont.Family || got.TextFont.PointSize != 40 || got.TextColor != want.TextColor || got.ShowEnding || got.AlignH != 0 {
		t.Fatalf("%+v", got)
	}
	// the other options stay the theme's, and so do the text effects
	if got.AlignV != base.AlignV || got.InfoFont.PointSize != base.InfoFont.PointSize || got.UseShadow != base.UseShadow {
		t.Fatalf("%+v", got)
	}
	if base.TextFont.PointSize == 40 || base.With(nil).TextColor != base.TextColor {
		t.Fatal("the theme changed")
	}
}

func TestSongBackgroundScalingGoesWithPicture(t *testing.T) {
	base := Default()
	base.Passive.BackgroundFit = 1
	for style, want := range map[string]int{
		`{"backgroundFit":2}`:                       1,
		`{"useBackground":false,"backgroundFit":2}`: 1,
		`{"useBackground":true,"backgroundFit":2}`:  2,
	} {
		if got, _ := base.WithSongBackground([]byte(style)); got.Passive.BackgroundFit != want {
			t.Errorf("%s: fit %d, want %d", style, got.Passive.BackgroundFit, want)
		}
	}
}
