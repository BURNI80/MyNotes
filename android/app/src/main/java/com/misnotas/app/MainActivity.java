package com.misnotas.app;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.database.Cursor;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.provider.DocumentsContract;
import android.provider.OpenableColumns;
import android.content.SharedPreferences;
import android.app.AlertDialog;
import android.view.Gravity;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class MainActivity extends Activity {
    private static final String BASE_URL = "http://127.0.0.1:" + LocalServer.PORT + "/";
    private static final int REQUEST_FILE = 1001;
    private static final int REQUEST_SAVE = 1002;
    private static final int REQUEST_OPEN_TEXT = 1003;
    private static final String GRAPH_CLIENT_ID = "1aeae918-7ca3-4c59-9f5a-f1951443ddef";
    private static final String GRAPH_TENANT_ID = "68519e48-83f3-435f-a38a-1a7aa77ba987";
    private static final String GRAPH_PACKAGE_NAME = "com.misnotas.app";
    private static final String GRAPH_SIGNATURE_HASH = "3H2gzY4qrfI1hkgdPYuHlq7kb64=";
    private static final String GRAPH_REDIRECT_URI = "msauth://" + GRAPH_PACKAGE_NAME + "/" + GRAPH_SIGNATURE_HASH;
    private static final String GRAPH_SCOPE = "offline_access Files.ReadWrite";
    private static final String GRAPH_PREFS = "microsoft_graph_auth";
    private static final String GRAPH_ACCESS_TOKEN = "access_token";
    private static final String GRAPH_REFRESH_TOKEN = "refresh_token";
    private static final String GRAPH_EXPIRES_AT = "expires_at";
    private static final String GRAPH_CODE_VERIFIER = "code_verifier";
    private static final String GRAPH_STATE = "state";
    private static final long MAX_FILE_BYTES = 64L * 1024L * 1024L;

    private WebView webView;
    private LocalServer server;
    private ValueCallback<Uri[]> filePathCallback;
    private String pendingSaveContent;
    private String pendingSaveName;
    private boolean openTextPending = false;
    private boolean graphLoginPending = false;
    private final ExecutorService ioExecutor = Executors.newSingleThreadExecutor();
    private final ExecutorService updateExecutor = Executors.newSingleThreadExecutor();
    private final AppUpdates appUpdates = new AppUpdates(this);

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        try {
            server = new LocalServer(this);
            server.start();
        } catch (IOException error) {
            showFatal("No se pudo iniciar el servidor local de Mis Notas.", error);
            return;
        }
        setupWebView();
        webView.loadUrl(BASE_URL);
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (webView != null) webView.onResume();
    }

    @Override
    protected void onPause() {
        if (webView != null) webView.onPause();
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        if (webView != null) {
            webView.loadUrl("about:blank");
            webView.destroy();
            webView = null;
        }
        if (server != null) {
            server.close();
            server = null;
        }
        ioExecutor.shutdownNow();
        updateExecutor.shutdownNow();
        super.onDestroy();
    }

    private void setupWebView() {
        webView = new WebView(this);
        webView.setBackgroundColor(Color.rgb(11, 15, 24));
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(true);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setMediaPlaybackRequiresUserGesture(true);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setTextZoom(100);
        settings.setUserAgentString(settings.getUserAgentString() + " MisNotasAndroid/1.0");
        webView.addJavascriptInterface(new AndroidBridge(), "MisNotasAndroid");
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return handleNavigation(request.getUrl());
            }

            @SuppressWarnings("deprecation")
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                return handleNavigation(Uri.parse(url));
            }
        });
        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (filePathCallback != null) filePathCallback.onReceiveValue(null);
                filePathCallback = callback;
                Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType("*/*");
                try {
                    startActivityForResult(intent, REQUEST_FILE);
                    return true;
                } catch (ActivityNotFoundException error) {
                    filePathCallback = null;
                    Toast.makeText(MainActivity.this, "No hay un selector de archivos disponible.", Toast.LENGTH_LONG).show();
                    return false;
                }
            }
        });
        setContentView(webView);
    }

    private boolean handleNavigation(Uri uri) {
        if (uri == null) return false;
        String scheme = uri.getScheme();
        if ("http".equalsIgnoreCase(scheme) || "https".equalsIgnoreCase(scheme)) {
            String host = uri.getHost();
            if (host == null || "127.0.0.1".equalsIgnoreCase(host) || "localhost".equalsIgnoreCase(host)) {
                return false;
            }
            openExternal(uri);
            return true;
        }
        if ("mailto".equalsIgnoreCase(scheme) || "tel".equalsIgnoreCase(scheme)
                || "market".equalsIgnoreCase(scheme) || "intent".equalsIgnoreCase(scheme)) {
            openExternal(uri);
            return true;
        }
        return true;
    }

    private void openExternal(Uri uri) {
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, uri);
            intent.addCategory(Intent.CATEGORY_BROWSABLE);
            startActivity(intent);
        } catch (ActivityNotFoundException error) {
            Toast.makeText(this, "No hay ninguna aplicación para abrir ese enlace.", Toast.LENGTH_LONG).show();
        }
    }

    /* ------------------------------------------------------------------ */
    /* OneDrive mediante Microsoft Graph                                  */
    /* ------------------------------------------------------------------ */

    private SharedPreferences graphPreferences() {
        return getSharedPreferences(GRAPH_PREFS, MODE_PRIVATE);
    }

    private static String base64Url(byte[] value) {
        return android.util.Base64.encodeToString(value,
                android.util.Base64.NO_WRAP | android.util.Base64.NO_PADDING | android.util.Base64.URL_SAFE);
    }

    private static String randomUrlValue(int bytes) {
        byte[] value = new byte[bytes];
        new SecureRandom().nextBytes(value);
        return base64Url(value);
    }

    private static String formValue(String value) throws Exception {
        return URLEncoder.encode(value == null ? "" : value, "UTF-8");
    }

    private String graphAuthorizeUrl(String verifier, String state) {
        return Uri.parse("https://login.microsoftonline.com/" + GRAPH_TENANT_ID + "/oauth2/v2.0/authorize")
                .buildUpon()
                .appendQueryParameter("client_id", GRAPH_CLIENT_ID)
                .appendQueryParameter("response_type", "code")
                .appendQueryParameter("redirect_uri", GRAPH_REDIRECT_URI)
                .appendQueryParameter("response_mode", "query")
                .appendQueryParameter("scope", GRAPH_SCOPE)
                .appendQueryParameter("state", state)
                .appendQueryParameter("code_challenge", base64Url(sha256(verifier.getBytes(StandardCharsets.US_ASCII))))
                .appendQueryParameter("code_challenge_method", "S256")
                .build()
                .toString();
    }

    private static byte[] sha256(byte[] value) {
        try {
            return MessageDigest.getInstance("SHA-256").digest(value);
        } catch (Exception error) {
            throw new IllegalStateException("No se pudo preparar el inicio de sesión.", error);
        }
    }

    private void beginGraphLogin() {
        if (graphLoginPending) return;
        graphLoginPending = true;
        String verifier = randomUrlValue(48);
        String state = randomUrlValue(24);
        graphPreferences().edit()
                .putString(GRAPH_CODE_VERIFIER, verifier)
                .putString(GRAPH_STATE, state)
                .apply();
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(graphAuthorizeUrl(verifier, state)));
            intent.addCategory(Intent.CATEGORY_BROWSABLE);
            startActivity(intent);
        } catch (ActivityNotFoundException error) {
            graphLoginPending = false;
            openTextPending = false;
            deliverFileResult(errorResult("No hay un navegador disponible para iniciar sesión en Microsoft."));
        }
    }

    private void handleGraphRedirect(Uri callback) {
        if (!graphLoginPending && graphPreferences().getString(GRAPH_STATE, null) == null) return;
        graphLoginPending = false;
        String error = callback.getQueryParameter("error");
        if (error != null && !error.trim().isEmpty()) {
            openTextPending = false;
            if ("access_denied".equalsIgnoreCase(error)) deliverFileResult(cancelledResult());
            else deliverFileResult(errorResult("Microsoft no autorizó el acceso: " + error));
            return;
        }
        String code = callback.getQueryParameter("code");
        String state = callback.getQueryParameter("state");
        String expectedState = graphPreferences().getString(GRAPH_STATE, null);
        if (code == null || code.trim().isEmpty() || expectedState == null || !expectedState.equals(state)) {
            openTextPending = false;
            deliverFileResult(errorResult("La respuesta de inicio de sesión de Microsoft no es válida."));
            return;
        }
        ioExecutor.execute(() -> {
            try {
                String verifier = graphPreferences().getString(GRAPH_CODE_VERIFIER, null);
                if (verifier == null) throw new IOException("Falta la verificación del inicio de sesión.");
                saveGraphToken(exchangeGraphCode(code, verifier));
                showGraphFiles(graphAccessToken());
            } catch (Exception loginError) {
                openTextPending = false;
                deliverFileResult(errorResult(errorMessage(loginError, "No se pudo iniciar sesión en Microsoft.")));
            }
        });
    }

    private JSONObject exchangeGraphCode(String code, String verifier) throws Exception {
        String body = "client_id=" + formValue(GRAPH_CLIENT_ID)
                + "&grant_type=authorization_code"
                + "&code=" + formValue(code)
                + "&redirect_uri=" + formValue(GRAPH_REDIRECT_URI)
                + "&scope=" + formValue(GRAPH_SCOPE)
                + "&code_verifier=" + formValue(verifier);
        return new JSONObject(graphRequest("POST", tokenEndpoint(), null, body, "application/x-www-form-urlencoded"));
    }

    private JSONObject refreshGraphToken(String refreshToken) throws Exception {
        String body = "client_id=" + formValue(GRAPH_CLIENT_ID)
                + "&grant_type=refresh_token"
                + "&refresh_token=" + formValue(refreshToken)
                + "&scope=" + formValue(GRAPH_SCOPE);
        return new JSONObject(graphRequest("POST", tokenEndpoint(), null, body, "application/x-www-form-urlencoded"));
    }

    private String tokenEndpoint() {
        return "https://login.microsoftonline.com/" + GRAPH_TENANT_ID + "/oauth2/v2.0/token";
    }

    private void saveGraphToken(JSONObject token) throws Exception {
        String access = token.optString("access_token", "");
        if (access.isEmpty()) throw new IOException(token.optString("error_description", "Microsoft no devolvió un token de acceso."));
        SharedPreferences.Editor editor = graphPreferences().edit()
                .putString(GRAPH_ACCESS_TOKEN, access)
                .putLong(GRAPH_EXPIRES_AT, System.currentTimeMillis() + Math.max(60, token.optLong("expires_in", 3600) - 60) * 1000L);
        String refresh = token.optString("refresh_token", "");
        if (!refresh.isEmpty()) editor.putString(GRAPH_REFRESH_TOKEN, refresh);
        editor.remove(GRAPH_CODE_VERIFIER).remove(GRAPH_STATE).apply();
    }

    private String graphAccessToken() throws Exception {
        SharedPreferences prefs = graphPreferences();
        String access = prefs.getString(GRAPH_ACCESS_TOKEN, null);
        if (access != null && prefs.getLong(GRAPH_EXPIRES_AT, 0) > System.currentTimeMillis()) return access;
        String refresh = prefs.getString(GRAPH_REFRESH_TOKEN, null);
        if (refresh == null || refresh.isEmpty()) return null;
        saveGraphToken(refreshGraphToken(refresh));
        return graphPreferences().getString(GRAPH_ACCESS_TOKEN, null);
    }

    private static String readResponse(HttpURLConnection connection) throws IOException {
        InputStream input = connection.getResponseCode() >= 400
                ? connection.getErrorStream()
                : connection.getInputStream();
        if (input == null) return "";
        try (InputStream stream = input; BufferedReader reader = new BufferedReader(new InputStreamReader(stream, StandardCharsets.UTF_8))) {
            StringBuilder output = new StringBuilder();
            String line;
            while ((line = reader.readLine()) != null) output.append(line);
            return output.toString();
        }
    }

    private String graphRequest(String method, String endpoint, String token, String body, String contentType) throws Exception {
        HttpURLConnection connection = (HttpURLConnection) new URL(endpoint).openConnection();
        connection.setRequestMethod(method);
        connection.setConnectTimeout(20000);
        connection.setReadTimeout(30000);
        connection.setInstanceFollowRedirects(true);
        if (token != null && !token.isEmpty()) connection.setRequestProperty("Authorization", "Bearer " + token);
        if (body != null) {
            connection.setDoOutput(true);
            connection.setRequestProperty("Content-Type", contentType == null ? "application/octet-stream" : contentType);
            byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
            try (OutputStream output = connection.getOutputStream()) {
                output.write(bytes);
            }
        }
        int status = connection.getResponseCode();
        String response = readResponse(connection);
        connection.disconnect();
        if (status < 200 || status >= 300) {
            String message = response;
            try { message = new JSONObject(response).optString("error_description", response); } catch (Exception ignored) {}
            throw new IOException("Microsoft Graph (" + status + "): " + message);
        }
        return response;
    }

    private byte[] graphRequestBytes(String endpoint, String token, byte[] body) throws Exception {
        HttpURLConnection connection = (HttpURLConnection) new URL(endpoint).openConnection();
        connection.setRequestMethod(body == null ? "GET" : "PUT");
        connection.setConnectTimeout(20000);
        connection.setReadTimeout(30000);
        connection.setInstanceFollowRedirects(true);
        connection.setRequestProperty("Authorization", "Bearer " + token);
        if (body != null) {
            connection.setDoOutput(true);
            connection.setRequestProperty("Content-Type", "application/octet-stream");
            try (OutputStream output = connection.getOutputStream()) { output.write(body); }
        }
        int status = connection.getResponseCode();
        InputStream input = status >= 400 ? connection.getErrorStream() : connection.getInputStream();
        byte[] response = input == null ? new byte[0] : readBytes(input);
        connection.disconnect();
        if (status < 200 || status >= 300) {
            String message = new String(response, StandardCharsets.UTF_8);
            try { message = new JSONObject(message).optString("error", message); } catch (Exception ignored) {}
            throw new IOException("Microsoft Graph (" + status + "): " + message);
        }
        return response;
    }

    private static byte[] readBytes(InputStream input) throws IOException {
        try (InputStream stream = input; ByteArrayOutputStream output = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[8192];
            int read;
            while ((read = stream.read(buffer)) != -1) output.write(buffer, 0, read);
            return output.toByteArray();
        }
    }

    private static final class GraphItem {
        final String id;
        final String name;

        GraphItem(String id, String name) {
            this.id = id;
            this.name = name;
        }
    }

    private List<GraphItem> findGraphItems(String token) throws Exception {
        String endpoint = "https://graph.microsoft.com/v1.0/me/drive/root/search(q='.mynotes')"
                + "?$select=id,name,file,size,lastModifiedDateTime&$top=100";
        JSONObject response = new JSONObject(graphRequest("GET", endpoint, token, null, null));
        org.json.JSONArray values = response.optJSONArray("value");
        List<GraphItem> items = new ArrayList<>();
        if (values != null) {
            for (int index = 0; index < values.length(); index++) {
                JSONObject item = values.optJSONObject(index);
                if (item == null) continue;
                String id = item.optString("id", "");
                String name = item.optString("name", "");
                if (!id.isEmpty() && name.toLowerCase(Locale.ROOT).endsWith(".mynotes")) items.add(new GraphItem(id, name));
            }
        }
        return items;
    }

    private void showGraphFiles(String token) {
        if (token == null || token.isEmpty()) {
            runOnUiThread(this::beginGraphLogin);
            return;
        }
        try {
            List<GraphItem> items = findGraphItems(token);
            runOnUiThread(() -> {
                if (items.isEmpty()) {
                    openTextPending = false;
                    deliverFileResult(errorResult("No se encontraron archivos .mynotes en OneDrive."));
                    return;
                }
                String[] labels = new String[items.size()];
                for (int index = 0; index < items.size(); index++) labels[index] = items.get(index).name;
                new AlertDialog.Builder(this)
                        .setTitle("Abrir cuaderno de OneDrive")
                        .setItems(labels, (dialog, which) -> {
                            GraphItem selected = items.get(which);
                            ioExecutor.execute(() -> readGraphFile(selected, token));
                        })
                        .setOnCancelListener(dialog -> {
                            openTextPending = false;
                            deliverFileResult(cancelledResult());
                        })
                        .show();
            });
        } catch (Exception error) {
            openTextPending = false;
            deliverFileResult(errorResult(errorMessage(error, "No se pudieron consultar los archivos de OneDrive.")));
        }
    }

    private void readGraphFile(GraphItem item, String token) {
        try {
            byte[] bytes = graphRequestBytes("https://graph.microsoft.com/v1.0/me/drive/items/" + Uri.encode(item.id) + "/content", token, null);
            JSONObject result = new JSONObject();
            result.put("ok", true);
            result.put("source", "graph");
            result.put("itemId", item.id);
            result.put("name", item.name);
            result.put("text", new String(bytes, StandardCharsets.UTF_8));
            result.put("writable", true);
            openTextPending = false;
            deliverFileResult(result);
        } catch (Exception error) {
            openTextPending = false;
            deliverFileResult(errorResult(errorMessage(error, "No se pudo leer el archivo de OneDrive.")));
        }
    }

    private JSONObject readGraphTextFile(String itemId) throws Exception {
        String token = graphAccessToken();
        if (token == null) throw new IOException("La sesión de OneDrive ha caducado. Vuelve a abrir el archivo.");
        byte[] bytes = graphRequestBytes("https://graph.microsoft.com/v1.0/me/drive/items/" + Uri.encode(itemId) + "/content", token, null);
        return new JSONObject().put("ok", true).put("source", "graph").put("itemId", itemId)
                .put("text", new String(bytes, StandardCharsets.UTF_8)).put("writable", true);
    }

    private JSONObject writeGraphTextFile(String itemId, String content) throws Exception {
        String token = graphAccessToken();
        if (token == null) throw new IOException("La sesión de OneDrive ha caducado. Vuelve a abrir el archivo.");
        graphRequestBytes("https://graph.microsoft.com/v1.0/me/drive/items/" + Uri.encode(itemId) + "/content",
                token, (content == null ? "" : content).getBytes(StandardCharsets.UTF_8));
        return new JSONObject().put("ok", true);
    }

    private void beginOpenOneDriveText() {
        if (openTextPending || graphLoginPending) {
            deliverFileResult(errorResult("Ya hay una operación de OneDrive abierta."));
            return;
        }
        openTextPending = true;
        ioExecutor.execute(() -> {
            try {
                String token = graphAccessToken();
                if (token == null) runOnUiThread(this::beginGraphLogin);
                else showGraphFiles(token);
            } catch (Exception error) {
                openTextPending = false;
                deliverFileResult(errorResult(errorMessage(error, "No se pudo abrir OneDrive.")));
            }
        });
    }

    /* ------------------------------------------------------------------ */
    /* Selector de archivo .mynotes (SAF)                                  */
    /* ------------------------------------------------------------------ */

    private void beginOpenText() {
        if (openTextPending) {
            deliverFileResult(errorResult("Ya hay un selector de archivos abierto."));
            return;
        }
        openTextPending = true;
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("*/*");
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION
                | Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        try {
            startActivityForResult(intent, REQUEST_OPEN_TEXT);
        } catch (ActivityNotFoundException error) {
            openTextPending = false;
            deliverFileResult(errorResult("No hay un selector de archivos disponible."));
        }
    }

    private void takePersistablePermissions(Uri uri, Intent data) {
        if (uri == null || data == null) return;
        int flags = data.getFlags() & (Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
        if ((flags & Intent.FLAG_GRANT_READ_URI_PERMISSION) == 0) flags |= Intent.FLAG_GRANT_READ_URI_PERMISSION;
        try {
            getContentResolver().takePersistableUriPermission(uri, flags);
        } catch (Exception error) {
            try {
                getContentResolver().takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
            } catch (Exception ignored) {
                // Algunos proveedores no permiten permisos persistentes; el URI
                // seguirá disponible mientras dure la sesión.
            }
        }
    }

    private void readSelectedFile(Uri uri) {
        try {
            String text = readUriText(uri);
            String name = displayNameFor(uri);
            boolean writable = isWritable(uri);
            JSONObject result = new JSONObject();
            result.put("ok", true);
            result.put("uri", uri.toString());
            result.put("name", name);
            result.put("text", text);
            result.put("writable", writable);
            deliverFileResult(result);
        } catch (Exception error) {
            deliverFileResult(errorResult(errorMessage(error, "No se pudo leer el archivo.")));
        }
    }

    private String readUriText(Uri uri) throws IOException {
        InputStream input = getContentResolver().openInputStream(uri);
        if (input == null) throw new IOException("No se pudo abrir el archivo.");
        try (InputStream stream = input; ByteArrayOutputStream output = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[8192];
            long total = 0;
            int read;
            while ((read = stream.read(buffer)) != -1) {
                total += read;
                if (total > MAX_FILE_BYTES) {
                    throw new IOException("El archivo es demasiado grande para abrirlo en el móvil.");
                }
                output.write(buffer, 0, read);
            }
            return output.toString("UTF-8");
        }
    }

    private String displayNameFor(Uri uri) {
        String name = null;
        try (Cursor cursor = getContentResolver().query(uri, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) {
                int index = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                if (index >= 0) name = cursor.getString(index);
            }
        } catch (Exception ignored) {
            // Se usa el último segmento del URI.
        }
        if (name == null || name.trim().isEmpty()) {
            name = uri.getLastPathSegment();
            if (name != null) {
                int slash = name.lastIndexOf('/');
                if (slash >= 0) name = name.substring(slash + 1);
                int colon = name.lastIndexOf(':');
                if (colon >= 0 && colon + 1 < name.length()) name = name.substring(colon + 1);
            }
        }
        if (name == null || name.trim().isEmpty()) name = "MisNotas.mynotes";
        return name;
    }

    private boolean isWritable(Uri uri) {
        try (Cursor cursor = getContentResolver().query(
                uri,
                new String[]{DocumentsContract.Document.COLUMN_FLAGS},
                null,
                null,
                null
        )) {
            if (cursor == null || !cursor.moveToFirst()) return false;
            int index = cursor.getColumnIndex(DocumentsContract.Document.COLUMN_FLAGS);
            if (index < 0 || cursor.isNull(index)) return false;
            int flags = cursor.getInt(index);
            return (flags & DocumentsContract.Document.FLAG_SUPPORTS_WRITE) != 0;
        } catch (Exception error) {
            return false;
        }
    }

    private OutputStream openWritableStream(Uri uri) throws IOException {
        // No usamos openFileDescriptor()/AutoCloseOutputStream aquí. Algunos
        // proveedores cloud (incluido OneDrive) devuelven un descriptor que
        // se puede leer pero falla con EBADF al escribir. ContentResolver
        // adapta el stream al proveedor y es el flujo recomendado por SAF.
        OutputStream output = getContentResolver().openOutputStream(uri);
        if (output == null) throw new IOException("No se pudo abrir el archivo de destino.");
        if (output instanceof FileOutputStream) {
            try {
                // "w" no siempre trunca en proveedores SAF. La truncación
                // explícita evita que queden bytes de una versión anterior.
                ((FileOutputStream) output).getChannel().truncate(0);
            } catch (Exception ignored) {
                // El proveedor puede usar un stream no truncable; la escritura
                // sigue siendo válida y el cierre comunica el fin de edición.
            }
        }
        return output;
    }

    private void writeUriText(Uri uri, byte[] bytes) throws IOException {
        try (OutputStream output = openWritableStream(uri)) {
            output.write(bytes);
            output.flush();
        }
    }

    private void deliverFileResult(JSONObject payload) {
        final String json = payload == null ? "{}" : payload.toString();
        runOnUiThread(() -> {
            if (webView == null) return;
            String script = "window.misNotasAndroidFileResult && window.misNotasAndroidFileResult(" + JSONObject.quote(json) + ");";
            webView.evaluateJavascript(script, null);
        });
    }

    private static JSONObject cancelledResult() {
        try {
            return new JSONObject().put("ok", false).put("cancelled", true);
        } catch (Exception error) {
            return new JSONObject();
        }
    }

    private static JSONObject errorResult(String message) {
        try {
            return new JSONObject().put("ok", false).put("error", message == null ? "Error desconocido." : message);
        } catch (Exception error) {
            return new JSONObject();
        }
    }

    private static String errorMessage(Exception error, String fallback) {
        String message = error == null ? null : error.getMessage();
        return message == null || message.trim().isEmpty() ? fallback : message;
    }

    /* ------------------------------------------------------------------ */
    /* Guardar copia .mynotes                                              */
    /* ------------------------------------------------------------------ */

    private void beginSave(String name, String content) {
        pendingSaveName = safeFileName(name);
        pendingSaveContent = content == null ? "" : content;
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("application/octet-stream");
        intent.putExtra(Intent.EXTRA_TITLE, pendingSaveName);
        try {
            startActivityForResult(intent, REQUEST_SAVE);
        } catch (ActivityNotFoundException error) {
            pendingSaveContent = null;
            pendingSaveName = null;
            Toast.makeText(this, "No hay un gestor de archivos disponible.", Toast.LENGTH_LONG).show();
        }
    }

    private static String safeFileName(String value) {
        String name = value == null ? "" : value.replaceAll("[\\\\/:*?\"<>|]", "-").trim();
        if (name.isEmpty()) name = "MisNotas.mynotes";
        if (!name.toLowerCase(Locale.ROOT).endsWith(".mynotes")) name += ".mynotes";
        return name;
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQUEST_FILE) {
            if (filePathCallback == null) return;
            Uri[] result = null;
            if (resultCode == RESULT_OK && data != null && data.getData() != null) {
                result = new Uri[]{data.getData()};
            }
            filePathCallback.onReceiveValue(result);
            filePathCallback = null;
            return;
        }
        if (requestCode == REQUEST_OPEN_TEXT) {
            openTextPending = false;
            if (resultCode != RESULT_OK || data == null || data.getData() == null) {
                deliverFileResult(cancelledResult());
                return;
            }
            final Uri uri = data.getData();
            takePersistablePermissions(uri, data);
            ioExecutor.execute(() -> readSelectedFile(uri));
            return;
        }
        if (requestCode == REQUEST_SAVE) {
            if (resultCode == RESULT_OK && data != null && data.getData() != null && pendingSaveContent != null) {
                try (OutputStream output = openWritableStream(data.getData())) {
                    output.write(pendingSaveContent.getBytes(StandardCharsets.UTF_8));
                    output.flush();
                    Toast.makeText(this, "Copia .mynotes guardada.", Toast.LENGTH_LONG).show();
                } catch (Exception error) {
                    Toast.makeText(this, "No se pudo guardar la copia: " + errorMessage(error, "error desconocido"), Toast.LENGTH_LONG).show();
                }
            }
            pendingSaveContent = null;
            pendingSaveName = null;
            return;
        }
    }

    @Override
    public void onBackPressed() {
        if (webView == null) {
            finish();
            return;
        }
        webView.evaluateJavascript(
                "(function(){try{return !!(window.misNotasAndroidBack&&window.misNotasAndroidBack());}catch(e){return false;}})()",
                value -> {
                    if ("true".equals(value)) return;
                    if (webView != null && webView.canGoBack()) webView.goBack();
                    else finish();
                }
        );
    }

    private void showFatal(String message, Exception error) {
        TextView text = new TextView(this);
        text.setText(message + (error == null || error.getMessage() == null ? "" : "\n\n" + error.getMessage()));
        text.setTextColor(Color.WHITE);
        text.setTextSize(16);
        text.setGravity(Gravity.CENTER);
        text.setBackgroundColor(Color.rgb(11, 15, 24));
        text.setPadding(48, 48, 48, 48);
        setContentView(text);
    }

    private final class AndroidBridge {
        @JavascriptInterface
        public void checkAppUpdate() {
            updateExecutor.execute(() -> runUpdateAction(appUpdates::check));
        }

        @JavascriptInterface
        public void downloadAppUpdate() {
            updateExecutor.execute(() -> runUpdateAction(() -> { appUpdates.download(); return null; }));
        }

        @JavascriptInterface
        public void installAppUpdate() {
            runOnUiThread(() -> runUpdateAction(() -> { appUpdates.install(); return null; }));
        }

        @JavascriptInterface
        public void openTextFile() {
            runOnUiThread(() -> beginOpenText());
        }


        @JavascriptInterface
        public String readTextFile(String uriString) {
            try {
                if (uriString == null || uriString.trim().isEmpty()) throw new IOException("Archivo no válido.");
                Uri uri = Uri.parse(uriString);
                JSONObject result = new JSONObject();
                result.put("ok", true);
                result.put("uri", uri.toString());
                result.put("name", displayNameFor(uri));
                result.put("text", readUriText(uri));
                result.put("writable", isWritable(uri));
                return result.toString();
            } catch (Exception error) {
                return errorResult(errorMessage(error, "No se pudo leer el archivo.")).toString();
            }
        }

        @JavascriptInterface
        public String writeTextFile(String uriString, String content) {
            try {
                if (uriString == null || uriString.trim().isEmpty()) throw new IOException("Archivo no válido.");
                Uri uri = Uri.parse(uriString);
                byte[] bytes = (content == null ? "" : content).getBytes(StandardCharsets.UTF_8);
                writeUriText(uri, bytes);
                return new JSONObject().put("ok", true).toString();
            } catch (Exception error) {
                return errorResult(errorMessage(error, "No se pudo guardar en el archivo.")).toString();
            }
        }

        @JavascriptInterface
        public void saveTextFile(String name, String content) {
            runOnUiThread(() -> beginSave(name, content));
        }

    }

    private interface UpdateAction { String run() throws Exception; }

    private void runUpdateAction(UpdateAction action) {
        JSONObject result;
        try {
            String version = action.run();
            result = new JSONObject().put("ok", true).put("version", version);
        } catch (Exception error) {
            result = errorResult(errorMessage(error, "No se pudo actualizar Mis Notas."));
        }
        String payload = JSONObject.quote(result.toString());
        runOnUiThread(() -> {
            if (webView != null) webView.evaluateJavascript("window.misNotasAndroidUpdateResult?.(" + payload + ")", null);
        });
    }
}
