package com.babayaga.gridshift;

import android.content.Context;
import android.content.SharedPreferences;
import android.media.AudioManager;
import android.webkit.JavascriptInterface;
import com.getcapacitor.Plugin;
import com.getcapacitor.annotation.CapacitorPlugin;
import org.json.JSONObject;

/**
 * A second copy of the page's localStorage. The WebView can take several seconds to write
 * localStorage to disk, so an app that is closed abruptly would lose the last moves.
 * The page uses it as window.GridShiftDisk, before the game starts.
 */
@CapacitorPlugin(name = "GameStore")
public class GameStorePlugin extends Plugin {

    private SharedPreferences store;

    @Override
    public void load() {
        store = getContext().getSharedPreferences("game_store", Context.MODE_PRIVATE);
        getBridge().getWebView().addJavascriptInterface(this, "GridShiftDisk");
    }

    @JavascriptInterface
    public String readAll() {
        return new JSONObject(store.getAll()).toString();
    }

    @JavascriptInterface
    public void write(String key, String value) {
        store.edit().putString(key, value).apply();
    }

    /** Is another app playing music? Asked while the game itself is silent. */
    @JavascriptInterface
    public boolean musicPlaying() {
        AudioManager audio = (AudioManager) getContext().getSystemService(Context.AUDIO_SERVICE);
        return audio != null && audio.isMusicActive();
    }

    @JavascriptInterface
    public void erase(String key) {
        store.edit().remove(key).apply();
    }
}
