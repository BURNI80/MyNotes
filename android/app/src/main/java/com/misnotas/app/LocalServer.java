package com.misnotas.app;

import android.content.Context;
import android.content.res.AssetManager;

import java.io.BufferedOutputStream;
import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URL;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.ThreadFactory;

final class LocalServer {
    static final int PORT = 53682;
    private static final String HOST = "127.0.0.1";

    private final AssetManager assets;
    private final ExecutorService clients = Executors.newCachedThreadPool(new ThreadFactory() {
        private int index;

        @Override
        public Thread newThread(Runnable runnable) {
            Thread thread = new Thread(runnable, "MisNotasHttp-" + (++index));
            thread.setDaemon(true);
            return thread;
        }
    });
    private ServerSocket serverSocket;
    private volatile boolean running;

    LocalServer(Context context) {
        this.assets = context.getAssets();
    }

    void start() throws IOException {
        serverSocket = new ServerSocket();
        serverSocket.setReuseAddress(true);
        serverSocket.bind(new InetSocketAddress(InetAddress.getByName(HOST), PORT));
        running = true;
        Thread acceptor = new Thread(this::acceptLoop, "MisNotasHttp");
        acceptor.setDaemon(true);
        acceptor.start();
    }

    private void acceptLoop() {
        while (running) {
            try {
                Socket client = serverSocket.accept();
                client.setSoTimeout(8000);
                clients.execute(() -> handle(client));
            } catch (IOException error) {
                // El servidor se cierra al terminar la actividad.
            }
        }
    }

    private void handle(Socket socket) {
        try (Socket client = socket;
             BufferedReader reader = new BufferedReader(new InputStreamReader(client.getInputStream(), StandardCharsets.ISO_8859_1));
             BufferedOutputStream output = new BufferedOutputStream(client.getOutputStream())) {
            String requestLine = reader.readLine();
            if (requestLine == null) return;
            String[] parts = requestLine.split(" ");
            if (parts.length < 2) return;
            String method = parts[0];
            String target = parts[1];
            String header;
            int headers = 0;
            while ((header = reader.readLine()) != null && !header.isEmpty() && headers++ < 100) {
                // Se descartan las cabeceras: esta app solo necesita el recurso solicitado.
            }
            if (!"GET".equals(method) && !"HEAD".equals(method)) {
                sendText(output, 405, "Método no permitido", "HEAD".equals(method));
                return;
            }
            String rawPath = target;
            int query = rawPath.indexOf('?');
            if (query >= 0) rawPath = rawPath.substring(0, query);
            if (rawPath.startsWith("http://") || rawPath.startsWith("https://")) {
                try {
                    rawPath = new URL(rawPath).getPath();
                } catch (Exception ignored) {
                    rawPath = "/";
                }
            }
            String path;
            try {
                path = URLDecoder.decode(rawPath, "UTF-8");
            } catch (Exception ignored) {
                path = rawPath;
            }
            if (path == null || path.isEmpty() || "/".equals(path) || "/index.html".equals(path)) {
                path = "/index.html";
            }
            if (!path.startsWith("/")) path = "/" + path;
            if (path.contains("..") || path.contains("\\")) {
                sendText(output, 404, "No encontrado", "HEAD".equals(method));
                return;
            }

            byte[] body;
            try (InputStream input = assets.open("www" + path)) {
                body = readAll(input);
            } catch (IOException error) {
                sendText(output, 404, "No encontrado", "HEAD".equals(method));
                return;
            }
            writeResponse(output, 200, "OK", mimeType(path), body, "HEAD".equals(method));
        } catch (Exception ignored) {
            // Una petición fallida no debe detener el servidor.
        }
    }

    private static byte[] readAll(InputStream input) throws IOException {
        ByteArrayOutputStream output = new ByteArrayOutputStream();
        byte[] buffer = new byte[8192];
        int read;
        while ((read = input.read(buffer)) >= 0) output.write(buffer, 0, read);
        return output.toByteArray();
    }

    private static void sendText(BufferedOutputStream output, int status, String message, boolean head) throws IOException {
        byte[] body = message.getBytes(StandardCharsets.UTF_8);
        writeResponse(output, status, status == 404 ? "Not Found" : "Error", "text/plain; charset=utf-8", body, head);
    }

    private static void writeResponse(BufferedOutputStream output, int status, String reason,
                                      String contentType, byte[] body, boolean head) throws IOException {
        String headers = "HTTP/1.1 " + status + " " + reason + "\r\n"
                + "Content-Type: " + contentType + "\r\n"
                + "Content-Length: " + body.length + "\r\n"
                + "Cache-Control: no-store\r\n"
                + "X-Content-Type-Options: nosniff\r\n"
                + "Connection: close\r\n\r\n";
        output.write(headers.getBytes(StandardCharsets.US_ASCII));
        if (!head) output.write(body);
        output.flush();
    }

    private static String mimeType(String path) {
        String lower = path.toLowerCase(Locale.ROOT);
        if (lower.endsWith(".html") || lower.endsWith(".htm")) return "text/html; charset=utf-8";
        if (lower.endsWith(".js") || lower.endsWith(".mjs")) return "application/javascript; charset=utf-8";
        if (lower.endsWith(".css")) return "text/css; charset=utf-8";
        if (lower.endsWith(".json")) return "application/json; charset=utf-8";
        if (lower.endsWith(".webmanifest")) return "application/manifest+json; charset=utf-8";
        if (lower.endsWith(".png")) return "image/png";
        if (lower.endsWith(".ico")) return "image/x-icon";
        if (lower.endsWith(".svg")) return "image/svg+xml";
        if (lower.endsWith(".woff2")) return "font/woff2";
        if (lower.endsWith(".woff")) return "font/woff";
        if (lower.endsWith(".ttf")) return "font/ttf";
        return "application/octet-stream";
    }

    void close() {
        running = false;
        if (serverSocket != null) {
            try {
                serverSocket.close();
            } catch (IOException ignored) {
                // Nada que hacer.
            }
            serverSocket = null;
        }
        clients.shutdownNow();
    }
}
