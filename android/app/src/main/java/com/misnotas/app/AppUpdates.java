package com.misnotas.app;

import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Arrays;

final class AppUpdates {
    private static final String REPO = "BURNI80/MyNotes";
    private static final String APK = "MisNotas.apk";
    private static final long MAX_APK_BYTES = 100L * 1024 * 1024;
    private final Activity activity;
    private URL asset;
    private String version;
    private long size;
    private volatile boolean downloaded;

    AppUpdates(Activity activity) {
        this.activity = activity;
    }

    String check() throws Exception {
        downloaded = false;
        asset = null;
        ByteArrayOutputStream response = new ByteArrayOutputStream();
        if (fetch(new URL("https://api.github.com/repos/" + REPO + "/releases/latest"), response, 1024 * 1024) < 0) {
            return null;
        }
        JSONObject release = new JSONObject(response.toString("UTF-8"));
        if (release.optBoolean("draft") || release.optBoolean("prerelease")) return null;
        String tag = release.optString("tag_name");
        String candidate = tag.replaceFirst("^v", "");
        if (!newerThan(candidate, installed().versionName)) return null;

        JSONArray assets = release.getJSONArray("assets");
        for (int i = 0; i < assets.length(); i++) {
            JSONObject item = assets.getJSONObject(i);
            if (!APK.equals(item.optString("name"))) continue;
            URL url = new URL(item.getString("browser_download_url"));
            String expected = "https://github.com/" + REPO + "/releases/download/" + tag + "/" + APK;
            long bytes = item.optLong("size");
            if (!expected.equals(url.toExternalForm()) || bytes <= 0 || bytes > MAX_APK_BYTES) continue;
            asset = url;
            size = bytes;
            version = candidate;
            return candidate;
        }
        return null;
    }

    void download() throws Exception {
        if (asset == null) throw new IOException("No hay una actualización disponible.");
        File file = apkFile(activity);
        if (downloaded && file.isFile()) return;
        File temporary = File.createTempFile("app-update-", ".apk", activity.getCacheDir());
        try {
            try (FileOutputStream output = new FileOutputStream(temporary)) {
                if (fetch(asset, output, size) != size) throw new IOException("La descarga de la APK está incompleta.");
            }
            PackageInfo current = installed();
            PackageInfo candidate = activity.getPackageManager().getPackageArchiveInfo(temporary.getPath(), PackageManager.GET_SIGNATURES);
            if (candidate == null || !current.packageName.equals(candidate.packageName) ||
                !Arrays.equals(current.signatures, candidate.signatures) || !version.equals(candidate.versionName) ||
                versionCode(candidate) <= versionCode(current)) {
                throw new IOException("La APK publicada no coincide con esta aplicación o versión.");
            }
            if (!temporary.renameTo(file)) throw new IOException("No se pudo preparar la APK descargada.");
            downloaded = true;
        } finally {
            temporary.delete();
        }
    }

    void install() throws Exception {
        if (!downloaded || !apkFile(activity).isFile()) throw new IOException("La actualización todavía no se ha descargado.");
        if (Build.VERSION.SDK_INT >= 26 && !activity.getPackageManager().canRequestPackageInstalls()) {
            activity.startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                Uri.parse("package:" + activity.getPackageName())));
            throw new IOException("Permite instalar desde Mis Notas y vuelve a pulsar Actualizar.");
        }
        Uri uri = Uri.parse("content://" + activity.getPackageName() + ".updates/" + APK);
        activity.startActivity(new Intent(Intent.ACTION_INSTALL_PACKAGE, uri)
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION));
    }

    static File apkFile(android.content.Context context) {
        return new File(context.getCacheDir(), "mynotes-update.apk");
    }

    private PackageInfo installed() throws PackageManager.NameNotFoundException {
        return activity.getPackageManager().getPackageInfo(activity.getPackageName(), PackageManager.GET_SIGNATURES);
    }

    private static long versionCode(PackageInfo info) {
        return Build.VERSION.SDK_INT >= 28 ? info.getLongVersionCode() : info.versionCode;
    }

    static boolean newerThan(String candidate, String installed) {
        if (!candidate.matches("[0-9]{1,9}\\.[0-9]{1,9}\\.[0-9]{1,9}") || installed == null ||
            !installed.matches("[0-9]{1,9}\\.[0-9]{1,9}\\.[0-9]{1,9}")) return false;
        String[] offered = candidate.split("\\.");
        String[] current = installed.split("\\.");
        for (int i = 0; i < offered.length; i++) {
            int comparison = Integer.compare(Integer.parseInt(offered[i]), Integer.parseInt(current[i]));
            if (comparison != 0) return comparison > 0;
        }
        return false;
    }

    private static long fetch(URL url, OutputStream output, long limit) throws IOException {
        for (int redirects = 0; redirects < 5; redirects++) {
            String host = url.getHost();
            if (!"https".equals(url.getProtocol()) || url.getUserInfo() != null ||
                (url.getPort() != -1 && url.getPort() != 443) ||
                !(host.equals("api.github.com") || host.equals("github.com") ||
                  host.equals("release-assets.githubusercontent.com") || host.equals("objects.githubusercontent.com"))) {
                throw new IOException("Origen de actualización no válido.");
            }
            HttpURLConnection connection = (HttpURLConnection) url.openConnection();
            connection.setInstanceFollowRedirects(false);
            connection.setConnectTimeout(10000);
            connection.setReadTimeout(15000);
            connection.setRequestProperty("User-Agent", "MisNotas-Android");
            try {
                int status = connection.getResponseCode();
                if (status >= 300 && status < 400) {
                    String location = connection.getHeaderField("Location");
                    if (location == null) throw new IOException("Redirección de actualización sin destino.");
                    url = new URL(url, location);
                    continue;
                }
                if (status == 404 && host.equals("api.github.com")) return -1;
                if (status != 200) throw new IOException("GitHub no pudo servir la actualización (" + status + ").");
                try (InputStream input = connection.getInputStream()) {
                    byte[] buffer = new byte[16384];
                    long total = 0;
                    for (int count; (count = input.read(buffer)) != -1;) {
                        total += count;
                        if (total > limit) throw new IOException("La actualización supera el tamaño esperado.");
                        output.write(buffer, 0, count);
                    }
                    return total;
                }
            } finally {
                connection.disconnect();
            }
        }
        throw new IOException("Demasiadas redirecciones de GitHub.");
    }
}
