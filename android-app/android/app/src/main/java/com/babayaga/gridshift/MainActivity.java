package com.babayaga.gridshift;

import android.graphics.Color;
import android.graphics.drawable.ColorDrawable;
import android.os.Build;
import android.os.Bundle;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import androidx.core.splashscreen.SplashScreen;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.WebViewListener;

/** Runs the game full screen and tells it how tall the phone's navigation bar is. */
public class MainActivity extends BridgeActivity {

    private volatile int navigationBottomDp = 0;

    /** Called from the game as GridShiftLayout.navigationBottom(). */
    public class LayoutInsets {

        @JavascriptInterface
        public int navigationBottom() {
            return navigationBottomDp;
        }
    }

    private void updateLayoutInsets() {
        WindowInsetsCompat insets = ViewCompat.getRootWindowInsets(getWindow().getDecorView());
        if (insets == null || getBridge() == null) return;
        int bottomPx = insets.getInsetsIgnoringVisibility(WindowInsetsCompat.Type.navigationBars()).bottom;
        navigationBottomDp = Math.round(bottomPx / getResources().getDisplayMetrics().density);
        getBridge().getWebView().evaluateJavascript("if(typeof sizeBoard==='function')sizeBoard();", null);
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // Hand over at once: Android's own ending slides the app up into place, which made the logo jump.
        SplashScreen.installSplashScreen(this).setOnExitAnimationListener(splash -> splash.remove());
        registerPlugin(GameStorePlugin.class);
        registerPlugin(GoogleSignInPlugin.class);
        registerPlugin(TouchPlugin.class);
        super.onCreate(savedInstanceState);
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            WindowManager.LayoutParams params = getWindow().getAttributes();
            params.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            getWindow().setAttributes(params);
        }
        enterImmersiveMode();
        showLaunchPictureUntilLoaded();
        getBridge().getWebView().addJavascriptInterface(new LayoutInsets(), "GridShiftLayout");
        getWindow()
            .getDecorView()
            .addOnLayoutChangeListener((view, l, t, r, b, oldL, oldT, oldR, oldB) -> updateLayoutInsets());
        getWindow().getDecorView().post(() -> updateLayoutInsets());
    }

    /** The page is see-through while it loads, so the splash picture behind it stays in view. */
    private void showLaunchPictureUntilLoaded() {
        WebView page = getBridge().getWebView();
        page.setBackgroundColor(Color.TRANSPARENT);
        getBridge()
            .addWebViewListener(
                new WebViewListener() {
                    @Override
                    public void onPageLoaded(WebView view) {
                        // by now the game has long covered it: stop drawing it on every frame
                        view.postDelayed(() -> {
                            int color = getColor(R.color.splash_background);
                            view.setBackgroundColor(color);
                            getWindow().setBackgroundDrawable(new ColorDrawable(color));
                        }, 3000);
                    }
                }
            );
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) enterImmersiveMode();
    }

    private void enterImmersiveMode() {
        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        controller.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
        controller.hide(WindowInsetsCompat.Type.systemBars());
    }
}
