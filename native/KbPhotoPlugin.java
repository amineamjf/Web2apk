package com.smartrv.app;

import android.content.ClipData;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.util.Base64;

import androidx.activity.result.ActivityResult;
import androidx.core.content.FileProvider;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.util.ArrayList;

/**
 * Transfert automatique des photos de compteurs vers Releve Clavier (Smart Keyboard), SANS aucun texte:
 * les octets de la photo telle que stockee dans RV2 sont ecrits dans le cache puis partages en lecture seule
 * (FileProvider + droit temporaire) avec l'activite de reception de Releve Clavier, qui renvoie la liste des
 * compteurs traites. Rien n'est envoye ailleurs; si Releve Clavier est absent, la methode repond ok=false.
 */
@CapacitorPlugin(name = "KbPhoto")
public class KbPhotoPlugin extends Plugin {
    private static final String KB_PKG = "com.smartkeyboard.releve";
    private static final String KB_ACT = "com.smartkeyboard.releve.PhotoReceiveActivity";

    @PluginMethod
    public void send(PluginCall call) {
        try {
            JSArray items = call.getArray("items");
            if (items == null || items.length() == 0) {
                JSObject o = new JSObject();
                o.put("ok", new JSArray());
                call.resolve(o);
                return;
            }
            Context c = getContext();
            File dir = new File(c.getCacheDir(), "kbphotos");
            dir.mkdirs();
            long now = System.currentTimeMillis();
            File[] old = dir.listFiles();
            if (old != null) for (File f : old) if (now - f.lastModified() > 3600_000L) f.delete();
            ClipData clip = null;
            ArrayList<String> meters = new ArrayList<>(), contracts = new ArrayList<>();
            for (int i = 0; i < items.length(); i++) {
                JSONObject o = items.getJSONObject(i);
                String data = o.optString("data", "");
                if (data.isEmpty()) continue;
                byte[] b = Base64.decode(data, Base64.DEFAULT);
                File f = new File(dir, "kb_" + System.nanoTime() + ".jpg");
                try (FileOutputStream os = new FileOutputStream(f)) {
                    os.write(b);
                }
                Uri u = FileProvider.getUriForFile(c, c.getPackageName() + ".fileprovider", f);
                if (clip == null) clip = ClipData.newRawUri("kbphoto", u);
                else clip.addItem(new ClipData.Item(u));
                meters.add(o.optString("meter", ""));
                contracts.add(o.optString("contract", ""));
            }
            if (clip == null) {
                JSObject o = new JSObject();
                o.put("ok", new JSArray());
                call.resolve(o);
                return;
            }
            Intent in = new Intent();
            in.setComponent(new ComponentName(KB_PKG, KB_ACT));
            in.setClipData(clip);
            in.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            in.putExtra("meters", meters.toArray(new String[0]));
            in.putExtra("contracts", contracts.toArray(new String[0]));
            startActivityForResult(call, in, "kbDone");
        } catch (Throwable t) {
            JSObject o = new JSObject();
            o.put("ok", new JSArray());
            o.put("error", String.valueOf(t.getMessage()));
            call.resolve(o);
        }
    }

    /** Envoie le tableau (JSON) vers Releve Clavier qui le fusionne dans son propre tableau. */
    @PluginMethod
    public void syncTable(PluginCall call) {
        try {
            JSArray items = call.getArray("items");
            JSObject none = new JSObject();
            none.put("count", -1);
            if (items == null || items.length() == 0) {
                call.resolve(none);
                return;
            }
            Context c = getContext();
            File dir = new File(c.getCacheDir(), "kbphotos");
            dir.mkdirs();
            File f = new File(dir, "kb_table_" + System.nanoTime() + ".json");
            try (FileOutputStream os = new FileOutputStream(f)) {
                os.write(items.toString().getBytes("UTF-8"));
            }
            Uri u = FileProvider.getUriForFile(c, c.getPackageName() + ".fileprovider", f);
            Intent in = new Intent();
            in.setComponent(new ComponentName(KB_PKG, KB_ACT));
            in.setClipData(ClipData.newRawUri("kbtable", u));
            in.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            in.putExtra("kind", "table");
            String cyc = call.getString("cycle");
            if (cyc != null && cyc.length() == 7) in.putExtra("cycle", cyc);
            if (Boolean.TRUE.equals(call.getBoolean("mirror", false))) in.putExtra("mirror", true);
            startActivityForResult(call, in, "kbDone");
        } catch (Throwable t) {
            JSObject o = new JSObject();
            o.put("count", -1);
            o.put("error", String.valueOf(t.getMessage()));
            call.resolve(o);
        }
    }

    /** Lit chez Releve Clavier les nouveaux index (fournisseur de contenu, sans aucun ecran). Lecture seule. */
    @PluginMethod
    public void pull(PluginCall call) {
        JSObject o = new JSObject();
        try {
            Uri u = Uri.parse("content://" + KB_PKG + ".bridge/pull");
            try (java.io.InputStream is = getContext().getContentResolver().openInputStream(u)) {
                java.io.ByteArrayOutputStream bo = new java.io.ByteArrayOutputStream();
                byte[] buf = new byte[64 * 1024];
                int n;
                while (is != null && (n = is.read(buf)) > 0) bo.write(buf, 0, n);
                o.put("json", new String(bo.toByteArray(), "UTF-8"));
            }
        } catch (Throwable t) {
            o.put("error", String.valueOf(t.getMessage()));
        }
        call.resolve(o);
    }

    @ActivityCallback
    private void kbDone(PluginCall call, ActivityResult result) {
        JSObject o = new JSObject();
        JSArray ok = new JSArray();
        try {
            if (result != null && result.getData() != null) {
                String[] a = result.getData().getStringArrayExtra("ok");
                if (a != null) for (String s : a) ok.put(s);
                o.put("count", result.getData().getIntExtra("count", -1));
                o.put("added", result.getData().getIntExtra("added", 0));
                o.put("updated", result.getData().getIntExtra("updated", 0));
                o.put("conflicts", result.getData().getIntExtra("conflicts", 0));
                o.put("aligned", result.getData().getIntExtra("aligned", 0));
                o.put("cleared", result.getData().getIntExtra("cleared", 0));
                o.put("refused", result.getData().getBooleanExtra("refused", false));
            }
        } catch (Throwable ignored) {
        }
        o.put("ok", ok);
        call.resolve(o);
    }

    /** Masque le clavier systeme (lettres) : utilise quand le champ Index et son clavier numerique integre sont actifs. */
    @PluginMethod
    public void hideKeyboard(PluginCall call) {
        try {
            getActivity().runOnUiThread(() -> {
                try {
                    android.view.View v = getBridge().getWebView();
                    android.view.inputmethod.InputMethodManager imm = (android.view.inputmethod.InputMethodManager)
                            getContext().getSystemService(android.content.Context.INPUT_METHOD_SERVICE);
                    if (imm != null && v != null) imm.hideSoftInputFromWindow(v.getWindowToken(), 0);
                } catch (Throwable ignored) {
                }
            });
        } catch (Throwable ignored) {
        }
        call.resolve();
    }
}
