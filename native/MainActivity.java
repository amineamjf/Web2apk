package com.smartrv.app;

import android.content.Intent;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;

import com.getcapacitor.BridgeActivity;

import org.json.JSONObject;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(SaveFilePlugin.class);
        registerPlugin(KbPhotoPlugin.class);
        super.onCreate(savedInstanceState);
        deliver(getIntent(), 2500);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        deliver(intent, 300);
    }

    /** Lien smartrv://kb/... venant de Smart Keyboard: transmis a la page (evenement kbimport). */
    private void deliver(Intent in, long delay) {
        try {
            if (in == null || in.getData() == null || !"smartrv".equals(in.getData().getScheme())) return;
            final String u = in.getData().toString();
            in.setData(null);
            new Handler(Looper.getMainLooper()).postDelayed(() -> {
                try {
                    String js = "window.KBPending=" + JSONObject.quote(u) + ";window.dispatchEvent(new Event('kbimport'));";
                    getBridge().getWebView().evaluateJavascript(js, null);
                } catch (Throwable ignored) {
                }
            }, delay);
        } catch (Throwable ignored) {
        }
    }
}
