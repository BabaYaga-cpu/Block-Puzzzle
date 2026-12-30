package com.babayaga.gridshift;

import android.content.Context;
import android.os.Build;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.webkit.JavascriptInterface;
import com.getcapacitor.Plugin;
import com.getcapacitor.annotation.CapacitorPlugin;
import org.json.JSONArray;
import org.json.JSONException;

/** Vibrations with their own length and strength. The page uses it as window.GridShiftTouch. */
@CapacitorPlugin(name = "GameTouch")
public class TouchPlugin extends Plugin {

    private Vibrator vibrator;

    @Override
    public void load() {
        vibrator = (Vibrator) getContext().getSystemService(Context.VIBRATOR_SERVICE);
        getBridge().getWebView().addJavascriptInterface(this, "GridShiftTouch");
    }

    /** pulses: [[length in ms, strength in %, pause after it in ms], ...] */
    @JavascriptInterface
    public void vibrate(String pulses) throws JSONException {
        if (vibrator == null || !vibrator.hasVibrator()) return;
        JSONArray list = new JSONArray(pulses);
        boolean canBeSoft = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && vibrator.hasAmplitudeControl();
        // on a phone that knows one strength only, a faint tick would be a full buzz
        if (!canBeSoft && list.getJSONArray(0).getInt(1) < 20) return;
        long[] times = new long[list.length() * 2 + 1];   // pause, pulse, pause, pulse, ... pause
        int[] strengths = new int[times.length];
        for (int i = 0; i < list.length(); i++) {
            JSONArray pulse = list.getJSONArray(i);
            times[2 * i + 1] = pulse.getLong(0);
            strengths[2 * i + 1] = Math.max(1, Math.min(255, Math.round(pulse.getInt(1) * 2.55f)));
            times[2 * i + 2] = pulse.optLong(2, 0);
        }
        if (canBeSoft) vibrator.vibrate(VibrationEffect.createWaveform(times, strengths, -1));
        else vibrator.vibrate(times, -1);
    }
}
