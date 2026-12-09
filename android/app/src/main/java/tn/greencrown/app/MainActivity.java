package tn.greencrown.app;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.animation.DecelerateInterpolator;
import android.webkit.CookieManager;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.ProgressBar;

import java.net.URISyntaxException;

/**
 * Green Crown for Android: the intro plays while the live site loads behind it, then the site takes the screen.
 * Pages of the site stay in the app; anything else (another site, a phone number, an e-mail) opens in its own app.
 */
public final class MainActivity extends Activity {

    /** The site. Every page under this address stays inside the app. */
    static final String HOME = "https://lassadmazed-oss.github.io/greencrown/";

    /** The intro shows at least this long (so it can be read), and never longer than the second number.
     *  Past PROGRESS_AFTER_MS a thin loading line appears under the name, so a slow line never looks frozen. */
    private static final long INTRO_MIN_MS = 1900, INTRO_MAX_MS = 12000, PROGRESS_AFTER_MS = 2500;

    private final Handler ui = new Handler(Looper.getMainLooper());
    private FrameLayout root;
    private WebView web;
    private View intro, offline;
    private ProgressBar progress;
    private long introStart;
    private boolean introGone, pageReady, failed;

    private View fullscreen;
    private WebChromeClient.CustomViewCallback fullscreenDone;
    private Back33 back33;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        setContentView(R.layout.main);
        root = findViewById(R.id.root);
        web = findViewById(R.id.web);
        intro = findViewById(R.id.intro);
        offline = findViewById(R.id.offline);
        progress = findViewById(R.id.progress);
        findViewById(R.id.retry).setOnClickListener(v -> retry());

        drawUnderBars();
        setUpWeb();
        if (Build.VERSION.SDK_INT >= 33) back33 = new Back33(this);

        if (state != null && web.restoreState(state) != null) {
            skipIntro();
        } else {
            web.loadUrl(HOME);
            playIntro();
        }
    }

    // ───────── the site ─────────

    private void setUpWeb() {
        if ((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0) WebView.setWebContentsDebuggingEnabled(true);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);                 // the site keeps the language, the login and the request in localStorage
        s.setMediaPlaybackRequiresUserGesture(false); // the films start by themselves, muted, as in the browser
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setTextZoom(100);                           // the site's own sizes, like Chrome
        s.setSupportZoom(false);                      // no pinch zoom inside the app
        s.setBuiltInZoomControls(false);
        s.setDisplayZoomControls(false);
        s.setUseWideViewPort(true);
        s.setLoadWithOverviewMode(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setSupportMultipleWindows(false);           // target=_blank comes back through shouldOverrideUrlLoading
        // the site can tell it runs in the app (to hide its «download the app» bar): «GreenCrownApp/1.0.0» at the end
        s.setUserAgentString(s.getUserAgentString() + " GreenCrownApp/" + versionName());

        // cream until the page paints its own background (the WebView's own default is white)
        web.setBackgroundColor(getColor(R.color.cream));

        CookieManager.getInstance().setAcceptCookie(true);

        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return openOutside(request.getUrl());
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                if (!failed) whenFontsReady(0);
                updateBack();
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()) showOffline();
            }

            @Override
            public void doUpdateVisitedHistory(WebView view, String url, boolean isReload) {
                updateBack();
            }

            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                // the page's engine stopped (memory, crash): start the screen again instead of closing the app
                if (view == web) {
                    root.removeView(web);
                    web.destroy();
                    web = null;
                    recreate();
                }
                return true;
            }
        });

        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onProgressChanged(WebView view, int newProgress) {
                progress.setProgress(newProgress, true);
            }

            @Override
            public void onShowCustomView(View view, CustomViewCallback done) {
                enterFullscreen(view, done);
            }

            @Override
            public void onHideCustomView() {
                leaveFullscreen();
            }
        });

        // a file the site offers to download opens in the phone's browser, which knows where to save it
        web.setDownloadListener((url, userAgent, disposition, mime, length) -> openOutside(Uri.parse(url)));
    }

    /** Returns false for the site's own pages (they stay here); opens everything else in its own app. */
    private boolean openOutside(Uri uri) {
        String url = uri.toString();
        String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase();
        if (scheme.equals("https") && (url.startsWith(HOME) || url.equals(HOME.substring(0, HOME.length() - 1)))) return false;
        if (scheme.equals("about") || scheme.equals("data") || scheme.equals("blob")) return false;

        Intent intent;
        if (scheme.equals("intent")) {
            try {
                intent = Intent.parseUri(url, Intent.URI_INTENT_SCHEME);
            } catch (URISyntaxException e) {
                return true;
            }
            intent.addCategory(Intent.CATEGORY_BROWSABLE);
            intent.setComponent(null);
            intent.setSelector(null);
        } else {
            intent = new Intent(Intent.ACTION_VIEW, uri);   // tel: opens the dialer, mailto: the mail app, https: the browser
        }
        try {
            startActivity(intent);
        } catch (ActivityNotFoundException ignored) {
            // nothing on the phone can open it: stay on the page
        }
        return true;
    }

    /** The home page hides its text until its own fonts are in (class «wf» on <html>); the intro waits for that too. */
    private void whenFontsReady(int tries) {
        if (web == null || failed) return;
        web.evaluateJavascript("document.documentElement.classList.contains('wf')", busy -> {
            if ("true".equals(busy) && tries < 20) ui.postDelayed(() -> whenFontsReady(tries + 1), 150);
            else whenPainted();
        });
    }

    /** Then wait until the page is really drawn, so the intro never fades onto a blank white screen. */
    private void whenPainted() {
        if (web == null || failed) return;
        web.postVisualStateCallback(1, new WebView.VisualStateCallback() {
            @Override
            public void onComplete(long requestId) {
                ui.postDelayed(() -> {
                    pageReady = true;
                    maybeEndIntro();
                }, 200);
            }
        });
    }

    // ───────── intro ─────────

    private void playIntro() {
        introStart = SystemClock.uptimeMillis();
        View mark = findViewById(R.id.mark), words = findViewById(R.id.words);

        mark.setAlpha(0f);
        mark.setScaleX(0.82f);
        mark.setScaleY(0.82f);
        mark.setTranslationY(dp(10));
        mark.animate().alpha(1f).scaleX(1f).scaleY(1f).translationY(0f)
                .setStartDelay(120).setDuration(700).setInterpolator(new DecelerateInterpolator(2f));

        words.setAlpha(0f);
        words.setTranslationY(dp(14));
        words.animate().alpha(1f).translationY(0f)
                .setStartDelay(520).setDuration(600).setInterpolator(new DecelerateInterpolator());

        ui.postDelayed(this::maybeEndIntro, INTRO_MIN_MS);
        ui.postDelayed(() -> {
            if (!introGone) progress.animate().alpha(1f).setDuration(300);
        }, PROGRESS_AFTER_MS);
        ui.postDelayed(this::endIntro, INTRO_MAX_MS);   // a slow line never keeps the intro on screen
    }

    private void maybeEndIntro() {
        if (introGone) return;
        if (SystemClock.uptimeMillis() - introStart < INTRO_MIN_MS) return;   // the call planned at INTRO_MIN_MS comes later
        if (pageReady || failed) endIntro();
    }

    private void endIntro() {
        if (introGone) return;
        introGone = true;
        intro.animate().alpha(0f).setStartDelay(0).setDuration(380).withEndAction(() -> intro.setVisibility(View.GONE));
    }

    private void skipIntro() {
        introGone = true;
        intro.setVisibility(View.GONE);
    }

    // ───────── no internet ─────────

    private void showOffline() {
        failed = true;
        offline.setVisibility(View.VISIBLE);
        web.setVisibility(View.INVISIBLE);
        maybeEndIntro();
    }

    private void retry() {
        failed = false;
        pageReady = false;
        offline.setVisibility(View.GONE);
        web.setVisibility(View.VISIBLE);
        String url = web.getUrl();
        web.loadUrl(url != null && url.startsWith(HOME) ? url : HOME);
    }

    // ───────── full-screen films ─────────

    private void enterFullscreen(View view, WebChromeClient.CustomViewCallback done) {
        if (fullscreen != null) {
            done.onCustomViewHidden();
            return;
        }
        fullscreen = view;
        fullscreenDone = done;
        view.setBackgroundColor(Color.BLACK);
        ((ViewGroup) getWindow().getDecorView()).addView(view,
                new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        if (Build.VERSION.SDK_INT >= 30) {
            WindowInsetsController c = getWindow().getInsetsController();
            if (c != null) {
                c.hide(WindowInsets.Type.systemBars());
                c.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            }
        } else {
            getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_FULLSCREEN
                    | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY);
        }
        updateBack();
    }

    private void leaveFullscreen() {
        if (fullscreen == null) return;
        ((ViewGroup) getWindow().getDecorView()).removeView(fullscreen);
        fullscreen = null;
        if (Build.VERSION.SDK_INT >= 30) {
            WindowInsetsController c = getWindow().getInsetsController();
            if (c != null) c.show(WindowInsets.Type.systemBars());
        }
        lightBars();
        if (fullscreenDone != null) fullscreenDone.onCustomViewHidden();
        fullscreenDone = null;
        updateBack();
    }

    // ───────── system bars ─────────

    /** Android 11+: the site runs edge to edge on cream, padded by the bars and the keyboard. Older phones keep their bars. */
    private void drawUnderBars() {
        Window w = getWindow();
        if (Build.VERSION.SDK_INT >= 30) {
            w.setDecorFitsSystemWindows(false);
            w.setStatusBarColor(Color.TRANSPARENT);
            w.setNavigationBarColor(Color.TRANSPARENT);
            root.setOnApplyWindowInsetsListener((v, insets) -> {
                android.graphics.Insets i = insets.getInsets(WindowInsets.Type.systemBars()
                        | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                v.setPadding(i.left, i.top, i.right, i.bottom);
                return WindowInsets.CONSUMED;
            });
        }
        lightBars();
    }

    /** Dark clock and buttons over the cream. */
    private void lightBars() {
        Window w = getWindow();
        if (Build.VERSION.SDK_INT >= 30) {
            WindowInsetsController c = w.getInsetsController();
            int light = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
            if (c != null) c.setSystemBarsAppearance(light, light);
        } else {
            int flags = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
            if (Build.VERSION.SDK_INT >= 26) {
                flags |= View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
                w.setNavigationBarColor(getColor(R.color.cream));
            }
            w.getDecorView().setSystemUiVisibility(flags);
        }
    }

    // ───────── back ─────────

    /** Back goes back in the site (or leaves the film), and only leaves the app on the first page. */
    boolean canGoBackInside() {
        return fullscreen != null || (web != null && web.canGoBack());
    }

    void goBackInside() {
        if (fullscreen != null) leaveFullscreen();
        else if (web != null && web.canGoBack()) web.goBack();
    }

    private void updateBack() {
        if (back33 != null) back33.update(canGoBackInside());
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {   // Android 12 and older; 13+ goes through Back33
        if (canGoBackInside()) goBackInside();
        else super.onBackPressed();
    }

    // ───────── life cycle ─────────

    @Override
    protected void onResume() {
        super.onResume();
        if (web != null) web.onResume();
    }

    @Override
    protected void onPause() {
        if (web != null) web.onPause();
        CookieManager.getInstance().flush();
        super.onPause();
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        if (web != null) web.saveState(out);
    }

    @Override
    protected void onDestroy() {
        ui.removeCallbacksAndMessages(null);
        if (back33 != null) back33.update(false);
        if (web != null) {
            root.removeView(web);
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }

    private String versionName() {
        try {
            return getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
        } catch (PackageManager.NameNotFoundException e) {
            return "1";
        }
    }

    private float dp(int v) {
        return v * getResources().getDisplayMetrics().density;
    }

    /** Android 13+: the back gesture is caught only while there is somewhere to go back to inside the app. */
    private static final class Back33 {
        private final MainActivity a;
        private final android.window.OnBackInvokedCallback callback;
        private boolean on;

        Back33(MainActivity a) {
            this.a = a;
            this.callback = a::goBackInside;
        }

        void update(boolean want) {
            if (want == on) return;
            android.window.OnBackInvokedDispatcher d = a.getOnBackInvokedDispatcher();
            if (want) d.registerOnBackInvokedCallback(android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT, callback);
            else d.unregisterOnBackInvokedCallback(callback);
            on = want;
        }
    }
}
