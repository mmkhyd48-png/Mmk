package in.mmkenterprises.app;

import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.net.Uri;
import android.widget.Toast;
import androidx.core.content.FileProvider;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import javax.net.ssl.HttpsURLConnection;

final class CatalogueDownloads {
    private static final long MAX_BYTES = 15 * 1024 * 1024;
    private static final String ROOT = "mmk-catalogue-pdfs";

    private final MainActivity activity;
    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private boolean downloading;

    CatalogueDownloads(MainActivity activity) {
        this.activity = activity;
    }

    private static boolean isStoreOrigin(Uri uri) {
        return "https".equals(uri.getScheme()) && uri.getUserInfo() == null &&
            (uri.getPort() == -1 || uri.getPort() == 443) &&
            ("mmkenterprises.in".equals(uri.getHost()) || "www.mmkenterprises.in".equals(uri.getHost()));
    }

    static boolean isPrivatePdf(Uri uri) {
        String path = uri.getEncodedPath();
        return isStoreOrigin(uri) && path != null &&
            path.matches("/api/admin/catalogues/[a-z0-9-]+/download");
    }

    void open(Uri uri, String cookies) {
        if (downloading || executor.isShutdown()) return;
        downloading = true;
        message("Opening catalogue PDF…");
        executor.execute(() -> {
            try {
                File file = download(uri, cookies, true);
                activity.runOnUiThread(() -> show(file));
            } catch (IOException e) {
                activity.runOnUiThread(() -> {
                    downloading = false;
                    if (!activity.isDestroyed()) message(e instanceof SessionExpired
                        ? "Sign in again in the MMK app to open this PDF."
                        : "Could not open the catalogue PDF. Try again.");
                });
            }
        });
    }

    private File download(Uri uri, String cookies, boolean allowRedirect) throws IOException {
        HttpsURLConnection connection = (HttpsURLConnection) new URL(uri.toString()).openConnection();
        try {
            connection.setInstanceFollowRedirects(false);
            connection.setConnectTimeout(15000);
            connection.setReadTimeout(20000);
            connection.setRequestProperty("Accept", "application/pdf");
            if (cookies != null && !cookies.isEmpty()) connection.setRequestProperty("Cookie", cookies);
            int status = connection.getResponseCode();
            if (status == 401 || status == 403) throw new SessionExpired();
            if (allowRedirect && status == 303) {
                String location = connection.getHeaderField("Location");
                if (location == null) throw new IOException();
                Uri target = Uri.parse(new URL(connection.getURL(), location).toString());
                String path = target.getEncodedPath();
                if (!isStoreOrigin(target) || !uri.getHost().equals(target.getHost()) ||
                    path == null || !path.matches("/catalogues/[a-z0-9-]+\\.pdf")) throw new IOException();
                return download(target, null, false);
            }
            String type = connection.getContentType();
            if (status != 200 || type == null || !"application/pdf".equalsIgnoreCase(type.split(";", 2)[0].trim())) {
                throw new IOException();
            }
            try (InputStream input = connection.getInputStream()) {
                return save(input);
            }
        } finally {
            connection.disconnect();
        }
    }

    private File save(InputStream input) throws IOException {
        File directory = new File(activity.getCacheDir(), ROOT);
        if (!directory.isDirectory() && !directory.mkdirs()) throw new IOException();
        File[] previous = directory.listFiles();
        if (previous != null) {
            long cutoff = System.currentTimeMillis() - TimeUnit.DAYS.toMillis(1);
            for (File file : previous) if (file.lastModified() < cutoff) file.delete();
        }
        byte[] signature = new byte[5];
        int read = 0;
        while (read < signature.length) {
            int count = input.read(signature, read, signature.length - read);
            if (count < 0) throw new IOException();
            read += count;
        }
        if (!Arrays.equals(signature, "%PDF-".getBytes(StandardCharsets.US_ASCII))) throw new IOException();
        File file = File.createTempFile("MMK-catalogue-", ".pdf", directory);
        try (FileOutputStream output = new FileOutputStream(file)) {
            output.write(signature);
            long size = signature.length;
            byte[] buffer = new byte[8192];
            int count;
            while ((count = input.read(buffer)) != -1) {
                size += count;
                if (size > MAX_BYTES || Thread.currentThread().isInterrupted()) throw new IOException();
                output.write(buffer, 0, count);
            }
        } catch (IOException e) {
            file.delete();
            throw e;
        }
        return file;
    }

    private void show(File file) {
        downloading = false;
        if (activity.isDestroyed() || activity.isFinishing()) {
            file.delete();
            return;
        }
        Uri uri = FileProvider.getUriForFile(activity, activity.getPackageName() + ".fileprovider", file);
        Intent intent = new Intent(Intent.ACTION_VIEW).setDataAndType(uri, "application/pdf");
        intent.setClipData(ClipData.newRawUri("MMK catalogue", uri));
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        try {
            activity.startActivity(intent);
        } catch (ActivityNotFoundException e) {
            message("Install a PDF viewer to open this catalogue.");
        }
    }

    private void message(String message) {
        Toast.makeText(activity, message, Toast.LENGTH_SHORT).show();
    }

    void close() {
        executor.shutdownNow();
    }

    private static final class SessionExpired extends IOException {}
}
