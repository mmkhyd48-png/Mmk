package in.mmkenterprises.app;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.MediaStore;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.LinearLayout;
import android.webkit.ValueCallback;
import android.webkit.CookieManager;
import android.webkit.WebChromeClient.FileChooserParams;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.widget.Toast;
import androidx.activity.OnBackPressedCallback;
import androidx.activity.result.ActivityResult;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.core.content.ContextCompat;
import androidx.coordinatorlayout.widget.CoordinatorLayout;
import androidx.core.content.FileProvider;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebChromeClient;
import com.getcapacitor.BridgeWebViewClient;
import java.io.File;
import java.io.IOException;
import java.util.LinkedHashSet;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.TimeUnit;

public class MainActivity extends BridgeActivity {
    private final CatalogueDownloads catalogueDownloads = new CatalogueDownloads(this);
    private static final String CAMERA_DIRECTORY = "mmk-camera";
    private static final int CAMERA_GRANTS =
        Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION;

    private ValueCallback<Uri[]> fileCallback;
    private File cameraFile;
    private Uri cameraUri;
    private boolean choosingFile;
    private boolean reviewCatalogueUpload;
    private PdfReview pdfReview;
    private boolean checkingUpdates;
    private final ActivityResultLauncher<Intent> fileLauncher = registerForActivityResult(
        new ActivityResultContracts.StartActivityForResult(), this::onFileResult
    );

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        if (getBridge() == null) return;

        WebView webView = getBridge().getWebView();
        configureBars(webView);
        installAppNavigation(webView);
        webView.getSettings().setSupportMultipleWindows(false);
        webView.setDownloadListener((url, userAgent, disposition, mime, size) -> {
            Uri uri = Uri.parse(url);
            if (CatalogueDownloads.isCataloguePdf(uri)) openCataloguePdf(uri);
        });
        getBridge().setWebViewClient(new BridgeWebViewClient(getBridge()) {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                // Keep live documents and API calls on Chromium's HTTPS and cookie stack.
                return request.getUrl().toString().equals(getBridge().getErrorUrl())
                    ? super.shouldInterceptRequest(view, request) : null;
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                if (!request.isForMainFrame()) return false;
                Uri uri = request.getUrl();
                if ("GET".equals(request.getMethod()) && CatalogueDownloads.isCataloguePdf(uri)) {
                    openCataloguePdf(uri);
                    return true;
                }
                String scheme = uri.getScheme();
                if ("https".equals(scheme)) {
                    if (isStoreUrl(uri) || uri.toString().equals(getBridge().getErrorUrl())) {
                        return super.shouldOverrideUrlLoading(view, request);
                    }
                    openExternal(Intent.ACTION_VIEW, uri);
                    return true;
                }
                if ("tel".equals(scheme)) openExternal(Intent.ACTION_DIAL, uri);
                else if ("mailto".equals(scheme)) openExternal(Intent.ACTION_SENDTO, uri);
                else if ("whatsapp".equals(scheme)) openExternal(Intent.ACTION_VIEW, uri);
                // Permit browser-local objects while keeping cleartext and other schemes out.
                else if ("blob".equals(scheme)) return false;
                return true;
            }
        });
        webView.setWebChromeClient(new BridgeWebChromeClient(getBridge()) {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (!isStoreUrl(Uri.parse(view.getUrl() == null ? "" : view.getUrl())) || choosingFile) {
                    callback.onReceiveValue(null);
                    return true;
                }
                chooseFiles(callback, params, Uri.parse(view.getUrl()));
                return true;
            }
        });
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (webView.canGoBack()) webView.goBack();
                else finish();
            }
        });
        pruneCameraCache();
    }

    private void openCataloguePdf(Uri uri) {
        String cookies = CatalogueDownloads.isPrivatePdf(uri) ? CookieManager.getInstance().getCookie(uri.toString()) : null;
        catalogueDownloads.open(uri, cookies);
    }

    void showPdfReview(Uri uri, Runnable useFile, Runnable cancelled) {
        if (pdfReview != null) pdfReview.dismiss();
        pdfReview = new PdfReview(this, uri, useFile, cancelled);
        pdfReview.show();
    }
    private void installAppNavigation(WebView webView) {
        ViewGroup container = (ViewGroup) webView.getParent();
        int height = Math.round(56 * getResources().getDisplayMetrics().density);
        ViewGroup.MarginLayoutParams webLayout = (ViewGroup.MarginLayoutParams) webView.getLayoutParams();
        webLayout.bottomMargin += height;
        webView.setLayoutParams(webLayout);

        LinearLayout navigation = new LinearLayout(this);
        navigation.setBackgroundColor(ContextCompat.getColor(this, R.color.mmk_stage));
        addNavigationButton(navigation, "Shop", () -> webView.loadUrl("https://mmkenterprises.in/"));
        addNavigationButton(navigation, "Admin", () -> webView.loadUrl("https://mmkenterprises.in/admin"));
        addNavigationButton(navigation, "Updates", this::checkForUpdates);

        CoordinatorLayout.LayoutParams layout = new CoordinatorLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, height
        );
        layout.gravity = android.view.Gravity.BOTTOM;
        container.addView(navigation, layout);
    }

    private void addNavigationButton(LinearLayout navigation, String label, Runnable action) {
        Button button = new Button(this, null, android.R.attr.borderlessButtonStyle);
        button.setAllCaps(false);
        button.setText(label);
        button.setTextColor(android.graphics.Color.WHITE);
        button.setOnClickListener(view -> action.run());
        navigation.addView(button, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.MATCH_PARENT, 1));
    }

    private void checkForUpdates() {
        if (checkingUpdates) return;
        checkingUpdates = true;
        Toast.makeText(this, "Checking for updates…", Toast.LENGTH_SHORT).show();
        new Thread(() -> {
            int version = -1;
            java.net.HttpURLConnection connection = null;
            try {
                connection = (java.net.HttpURLConnection) new java.net.URL(
                    "https://github.com/mmkhyd48-png/Mmk/releases/latest/download/android-update.json"
                ).openConnection();
                connection.setConnectTimeout(8000);
                connection.setReadTimeout(8000);
                connection.setUseCaches(false);
                int status = connection.getResponseCode();
                if (status == 404) {
                    version = 0;
                } else if (status == 200) {
                    try (java.io.InputStream input = connection.getInputStream()) {
                        java.io.ByteArrayOutputStream contents = new java.io.ByteArrayOutputStream();
                        byte[] buffer = new byte[512];
                        int count;
                        while ((count = input.read(buffer)) != -1) {
                            if (contents.size() + count > 4096) throw new IOException("Invalid update metadata");
                            contents.write(buffer, 0, count);
                        }
                        version = new org.json.JSONObject(
                            new String(contents.toByteArray(), java.nio.charset.StandardCharsets.UTF_8)
                        ).getInt("versionCode");
                    }
                }
            } catch (IOException | org.json.JSONException ignored) {
                // The menu reports an unavailable feed on the UI thread.
            } finally {
                if (connection != null) connection.disconnect();
            }
            int available = version;
            runOnUiThread(() -> showUpdateResult(available));
        }, "mmk-update-check").start();
    }

    private void showUpdateResult(int version) {
        checkingUpdates = false;
        if (isFinishing() || isDestroyed()) return;
        long installed;
        try {
            installed = androidx.core.content.pm.PackageInfoCompat.getLongVersionCode(
                getPackageManager().getPackageInfo(getPackageName(), 0)
            );
        } catch (android.content.pm.PackageManager.NameNotFoundException e) {
            return;
        }
        if (version > installed) {
            new androidx.appcompat.app.AlertDialog.Builder(this)
                .setTitle("MMK update available")
                .setMessage("Open GitHub Releases to download the new APK.")
                .setPositiveButton("Open release", (dialog, which) -> openExternal(Intent.ACTION_VIEW,
                    Uri.parse("https://github.com/mmkhyd48-png/Mmk/releases/latest")))
                .setNegativeButton("Later", null).show();
        } else {
            String message = version < 0 ? "Could not check for updates. Try again."
                : version == 0 ? "No Android release is published yet." : "You’re up to date.";
            Toast.makeText(this, message, Toast.LENGTH_LONG).show();
        }
    }

    private void configureBars(WebView webView) {
        int stage = ContextCompat.getColor(this, R.color.mmk_stage);
        WindowCompat.getInsetsController(getWindow(), webView).setAppearanceLightStatusBars(false);
        if (Build.VERSION.SDK_INT < 35) {
            getWindow().setStatusBarColor(stage);
            return;
        }
        // Android 15+ draws a transparent status bar for edge-to-edge activities.
        View container = (View) webView.getParent();
        container.setBackgroundColor(stage);
        ViewCompat.setOnApplyWindowInsetsListener(container, (view, insets) -> {
            var safe = insets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
            int keyboardBottom = insets.getInsets(WindowInsetsCompat.Type.ime()).bottom;
            view.setPadding(safe.left, safe.top, safe.right, Math.max(safe.bottom, keyboardBottom));
            return new WindowInsetsCompat.Builder(insets)
                .setInsets(WindowInsetsCompat.Type.systemBars(), Insets.NONE)
                .setInsets(WindowInsetsCompat.Type.displayCutout(), Insets.NONE)
                .setInsets(WindowInsetsCompat.Type.ime(), Insets.NONE)
                .build();
        });
        ViewCompat.requestApplyInsets(container);
    }

    private static boolean isStoreUrl(Uri uri) {
        String host = uri.getHost();
        return "https".equals(uri.getScheme()) && uri.getUserInfo() == null &&
            (uri.getPort() == -1 || uri.getPort() == 443) &&
            ("mmkenterprises.in".equalsIgnoreCase(host) || "www.mmkenterprises.in".equalsIgnoreCase(host));
    }

    private void openExternal(String action, Uri uri) {
        try {
            startActivity(new Intent(action, uri));
        } catch (ActivityNotFoundException | SecurityException error) {
            Toast.makeText(this, "No app can open this link.", Toast.LENGTH_SHORT).show();
        }
    }

    private void chooseFiles(ValueCallback<Uri[]> callback, FileChooserParams params, Uri page) {
        fileCallback = callback;
        choosingFile = true;
        Set<String> types = new LinkedHashSet<>();
        for (String accept : params.getAcceptTypes()) {
            for (String value : accept.split(",")) {
                String normalized = value.trim().toLowerCase(Locale.ROOT);
                switch (normalized) {
                    case ".jpg": case ".jpeg": normalized = "image/jpeg"; break;
                    case ".png": normalized = "image/png"; break;
                    case ".webp": normalized = "image/webp"; break;
                    case ".pdf": normalized = "application/pdf"; break;
                    default: break;
                }
                if (normalized.contains("/")) types.add(normalized);
            }
        }
        if (types.isEmpty() || types.contains("*/*")) {
            types.clear();
            types.add("image/*");
            types.add("application/pdf");
        }
        reviewCatalogueUpload = "/admin".equals(page.getPath()) &&
            types.size() == 1 && types.contains("application/pdf");
        Intent picker = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE);
        picker.setType(types.size() == 1 ? types.iterator().next() : "*/*");
        if (types.size() > 1) picker.putExtra(Intent.EXTRA_MIME_TYPES, types.toArray(new String[0]));
        picker.putExtra(Intent.EXTRA_ALLOW_MULTIPLE,
            params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);

        Intent camera = null;
        if (types.contains("image/*") || types.contains("image/jpeg")) camera = createCameraIntent();
        Intent chooser = Intent.createChooser(picker, "Choose a file");
        if (camera != null) chooser.putExtra(Intent.EXTRA_INITIAL_INTENTS, new Intent[] { camera });
        try {
            fileLauncher.launch(camera != null && params.isCaptureEnabled() && types.stream().allMatch(t -> t.startsWith("image/"))
                ? camera : chooser);
        } catch (ActivityNotFoundException | SecurityException error) {
            try {
                fileLauncher.launch(picker);
            } catch (ActivityNotFoundException | SecurityException unavailable) {
                finishFileSelection(null, false);
            }
        }
    }

    private Intent createCameraIntent() {
        Intent capture = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
        if (capture.resolveActivity(getPackageManager()) == null) return null;
        File directory = new File(getCacheDir(), CAMERA_DIRECTORY);
        try {
            if (!directory.isDirectory() && !directory.mkdirs()) return null;
            cameraFile = File.createTempFile("image-", ".jpg", directory);
            cameraUri = FileProvider.getUriForFile(this, getPackageName() + ".fileprovider", cameraFile);
            capture.putExtra(MediaStore.EXTRA_OUTPUT, cameraUri);
            capture.setClipData(ClipData.newRawUri("MMK camera upload", cameraUri));
            capture.addFlags(CAMERA_GRANTS);
            return capture;
        } catch (IOException | IllegalArgumentException error) {
            if (cameraFile != null) cameraFile.delete();
            cameraFile = null;
            cameraUri = null;
            return null;
        }
    }

    private void onFileResult(ActivityResult result) {
        if (!choosingFile) return;
        if (result.getResultCode() != Activity.RESULT_OK) {
            finishFileSelection(null, false);
            return;
        }
        if (cameraFile != null && cameraFile.length() > 0) {
            finishFileSelection(new Uri[] { cameraUri }, true);
            return;
        }
        Set<Uri> selected = new LinkedHashSet<>();
        Intent data = result.getData();
        if (data != null) {
            addFileUri(selected, data.getData());
            ClipData clip = data.getClipData();
            if (clip != null) {
                for (int index = 0; index < clip.getItemCount(); index++) {
                    addFileUri(selected, clip.getItemAt(index).getUri());
                }
            }
        }
        Uri[] files = selected.isEmpty() ? null : selected.toArray(new Uri[0]);
        if (reviewCatalogueUpload && files != null && files.length == 1) {
            showPdfReview(files[0], () -> finishFileSelection(files, false), () -> finishFileSelection(null, false));
        } else {
            finishFileSelection(files, false);
        }
    }

    private void addFileUri(Set<Uri> selected, Uri uri) {
        if (uri != null && "content".equals(uri.getScheme()) &&
            !(getPackageName() + ".fileprovider").equals(uri.getAuthority())) {
            selected.add(uri);
        }
    }

    private void finishFileSelection(Uri[] files, boolean keepCamera) {
        if (cameraUri != null) revokeUriPermission(cameraUri, CAMERA_GRANTS);
        if (cameraFile != null && !keepCamera) cameraFile.delete();
        cameraUri = null;
        cameraFile = null;
        choosingFile = false;
        reviewCatalogueUpload = false;
        ValueCallback<Uri[]> callback = fileCallback;
        fileCallback = null;
        if (callback != null) callback.onReceiveValue(files);
    }

    private void pruneCameraCache() {
        File[] oldImages = new File(getCacheDir(), CAMERA_DIRECTORY).listFiles();
        if (oldImages == null) return;
        long cutoff = System.currentTimeMillis() - TimeUnit.DAYS.toMillis(1);
        for (File image : oldImages) {
            if (image.isFile() && image.lastModified() < cutoff) image.delete();
        }
    }

    @Override
    public void onDestroy() {
        if (pdfReview != null) pdfReview.dismiss();
        catalogueDownloads.close();
        if (choosingFile) finishFileSelection(null, false);
        super.onDestroy();
    }
}
