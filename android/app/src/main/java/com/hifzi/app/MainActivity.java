package com.hifzi.app;

import android.content.Intent;
import android.os.Build;
import android.os.Bundle;
import android.os.SystemClock;
import android.util.Log;
import android.view.KeyEvent;
import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.view.ViewParent;
import android.view.WindowManager;
import android.widget.FrameLayout;
import android.widget.TextView;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    private static final String TAG = "AdhanCover";

    /**
     * The adhan page's first frame, drawn natively.
     *
     * The prayer alarm rings from the notification channel the moment it fires — the
     * system plays it, not the app — but the page it belongs to is a WebView screen.
     * On a cold start that page is a process, a bridge and a bundle away, so the
     * takeover used to sit on the splash while the call was already in the air.
     *
     * This cover is inflated on the launch itself ({@link #ACTION_ADHAN} intents) and
     * sits over the WebView until JS says the real page has painted
     * ({@link AdhanOverlay#adhanPageReady}). It is the same night surface as the page,
     * so what the reader sees keeps up with what they hear and the hand-off is not a
     * visible cut.
     */
    private static final long COVER_TIMEOUT_MS = 15_000L;

    /** Fade length when the page takes over — long enough to read as one screen. */
    private static final long COVER_FADE_MS = 180L;

    /**
     * How recent a "page is ready" report has to be for a launch to skip the cover.
     *
     * A foreground app gets `adhanReceived` before the receiver's `startActivity` lands,
     * so the page can already be painted when this activity sees the launch intent. In
     * that order a cover would be a flicker over a working page, not a first frame.
     */
    private static final long PAGE_READY_HOLDOFF_MS = 3_000L;

    /**
     * Device-clock instant (elapsedRealtime) the adhan page last reported itself
     * painted. Static because it belongs to the window, not to one activity instance.
     */
    private static long pageReadyAt = -1L;

    private View adhanCover;

    private final Runnable hideCoverTask = this::hideAdhanCover;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Local (in-app) update installer: must be registered before the bridge is built.
        registerPlugin(AppUpdater.class);
        // Prayer-time takeover (full-screen intent): opens the adhan page while the app
        // is closed. Registered with the rest before the bridge is built.
        registerPlugin(AdhanOverlay.class);
        // Home-screen widget: takes the day's snapshot out of the WebView and hands it
        // to the launcher. Registered with the rest before the bridge is built.
        registerPlugin(WirdWidget.class);
        // Recitation player card: mirrors the in-app <audio> playback onto an Android
        // notification + MediaSession, because a WebView has no navigator.mediaSession.
        registerPlugin(RecitationMedia.class);
        // Text-scale hold: keeps «الوضع البسيط» and the system font-size slider from
        // reflowing the app's layout, when the reader asks for that in Settings.
        registerPlugin(DisplayScale.class);
        // «حفظ على الهاتف»: copies a lecture out of the app's private store and into the
        // public Download/قُرّة folder, where the file manager and the music apps find it.
        registerPlugin(PhoneStorage.class);
        super.onCreate(savedInstanceState);

        applyAdhanWindowFlags(getIntent());
        showAdhanCoverFor(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        applyAdhanWindowFlags(intent);
        showAdhanCoverFor(intent);
    }

    @Override
    public void onDestroy() {
        if (adhanCover != null) adhanCover.removeCallbacks(hideCoverTask);
        super.onDestroy();
    }

    /**
     * A hardware volume key during the adhan means «كتم الأذان», not «change the ringer».
     *
     * Android normally handles these keys itself and the WebView never sees them, so the
     * page's mute button cannot help here. While an adhan is actually sounding we take the
     * key, stop every speaker we own (WebView audio through a JS event, the native fallback
     * service and the notification itself), and leave the system volume untouched. Outside
     * an adhan the keys behave exactly as they always did.
     */
    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        int keyCode = event.getKeyCode();
        if ((keyCode == KeyEvent.KEYCODE_VOLUME_UP || keyCode == KeyEvent.KEYCODE_VOLUME_DOWN)
            && AdhanOverlay.isAdhanSounding()) {
            if (event.getAction() == KeyEvent.ACTION_DOWN) {
                AdhanOverlay.silenceForVolumeKey(getApplicationContext());
            }
            return true;
        }
        return super.dispatchKeyEvent(event);
    }

    /**
     * Show the adhan page's first frame for a takeover launch, and only for one.
     *
     * Ordinary app launches, notification taps for other screens and the iqamah's own
     * card never reach here with {@link AdhanOverlay#ACTION_ADHAN}: the cover is the
     * adhan takeover's first frame, not a general splash.
     */
    private void showAdhanCoverFor(Intent intent) {
        if (intent == null || !AdhanOverlay.ACTION_ADHAN.equals(intent.getAction())) return;

        // Same surface, different kinds: a self-test is deliberately re-armed and may
        // show the cover, an iqamah card (should it ever carry this action) must not.
        String type = intent.getStringExtra(AdhanOverlayReceiver.EXTRA_TYPE);
        if (type != null && !"prayer".equals(type) && !"test".equals(type)) return;

        // The foreground path above can beat this launch to the screen.
        if (SystemClock.elapsedRealtime() - pageReadyAt < PAGE_READY_HOLDOFF_MS) return;

        showAdhanCover(intent.getStringExtra(AdhanOverlayReceiver.EXTRA_PRAYER_NAME));
    }

    private void showAdhanCover(String prayerName) {
        if (adhanCover != null || isFinishing() || isDestroyed()) return;

        ViewGroup root = findViewById(android.R.id.content);
        if (root == null) return;

        View cover = LayoutInflater.from(this).inflate(R.layout.adhan_cover, root, false);
        TextView label = cover.findViewById(R.id.adhan_cover_prayer);
        if (label != null) {
            if (prayerName != null && !prayerName.isEmpty()) {
                label.setText(getString(R.string.adhan_cover_prayer, prayerName));
            } else {
                label.setVisibility(View.GONE);
            }
        }

        root.addView(cover, new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.MATCH_PARENT));
        adhanCover = cover;
        // An escape hatch: if the WebView ever fails to boot, a tap reveals the app
        // instead of leaving a full-screen cover over a dead screen until the timeout.
        cover.setOnClickListener(v -> hideAdhanCover());
        cover.postDelayed(hideCoverTask, COVER_TIMEOUT_MS);
        Log.d(TAG, "Adhan cover shown for " + prayerName);
    }

    /**
     * JS reports the real adhan page painted: fade the cover away and remember when, so
     * a launch intent that arrives a beat later does not bring it back over a page that
     * is already on screen.
     */
    public void onAdhanPageReady() {
        pageReadyAt = SystemClock.elapsedRealtime();
        hideAdhanCover();
    }

    private void hideAdhanCover() {
        runOnUiThread(() -> {
            final View cover = adhanCover;
            if (cover == null) return;
            adhanCover = null;
            cover.removeCallbacks(hideCoverTask);
            cover.animate()
                .alpha(0f)
                .setDuration(COVER_FADE_MS)
                .withEndAction(() -> {
                    ViewParent parent = cover.getParent();
                    if (parent instanceof ViewGroup) ((ViewGroup) parent).removeView(cover);
                })
                .start();
            Log.d(TAG, "Adhan cover hidden");
        });
    }

    /**
     * The adhan takeover reaches the activity either from the full-screen intent or
     * straight from the receiver's own startActivity() (both described there), so it may
     * arrive over the lock screen with the screen off: draw above the keyguard and wake
     * the screen. Every other launch goes back to normal — the flags are cleared again
     * here because singleTask reuses this instance and the window would otherwise stay
     * unlocked-over-keyguard forever.
     *
     * setShowWhenLocked() and setTurnScreenOn() both arrived in API 27 (O_MR1); guarding
     * either one at O (26) would hit NoSuchMethodError on an Android 8.0 device, so the
     * pair shares one guard and the older versions use the window-flag equivalents.
     */
    private void applyAdhanWindowFlags(Intent intent) {
        boolean adhanLaunch = intent != null && AdhanOverlay.ACTION_ADHAN.equals(intent.getAction());
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
            setShowWhenLocked(adhanLaunch);
            setTurnScreenOn(adhanLaunch);
        } else if (adhanLaunch) {
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED
                | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON);
        } else {
            getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED
                | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON);
        }
    }
}
