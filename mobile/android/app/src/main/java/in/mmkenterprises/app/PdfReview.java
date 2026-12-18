package in.mmkenterprises.app;

import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.pdf.PdfRenderer;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.view.Gravity;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;
import androidx.appcompat.app.AlertDialog;
import java.io.IOException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

final class PdfReview {
    private final MainActivity activity;
    private final Uri uri;
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private final AlertDialog dialog;
    private final ImageView image;
    private final TextView status;
    private final Button previous;
    private final Button next;
    private int pageIndex;
    private boolean approved;

    PdfReview(MainActivity activity, Uri uri, Runnable useFile, Runnable cancelled) {
        this.activity = activity;
        this.uri = uri;
        LinearLayout content = new LinearLayout(activity);
        content.setOrientation(LinearLayout.VERTICAL);
        content.setMinimumHeight(activity.getResources().getDisplayMetrics().heightPixels / 2);
        image = new ImageView(activity);
        image.setScaleType(ImageView.ScaleType.FIT_CENTER);
        image.setContentDescription("PDF page");
        content.addView(image, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1));

        LinearLayout controls = new LinearLayout(activity);
        controls.setGravity(Gravity.CENTER_VERTICAL);
        previous = new Button(activity);
        previous.setText("Previous");
        previous.setOnClickListener(view -> load(pageIndex - 1));
        controls.addView(previous);
        status = new TextView(activity);
        status.setGravity(Gravity.CENTER);
        status.setAccessibilityLiveRegion(TextView.ACCESSIBILITY_LIVE_REGION_POLITE);
        controls.addView(status, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        next = new Button(activity);
        next.setText("Next");
        next.setOnClickListener(view -> load(pageIndex + 1));
        controls.addView(next);
        content.addView(controls);

        AlertDialog.Builder builder = new AlertDialog.Builder(activity)
            .setTitle(useFile == null ? "Catalogue preview" : "Review PDF")
            .setView(content)
            .setNegativeButton(useFile == null ? "Close" : "Cancel", null);
        if (useFile != null) builder.setPositiveButton("Use this PDF", (d, which) -> {
            approved = true;
            useFile.run();
        });
        dialog = builder.create();
        dialog.setOnDismissListener(d -> {
            worker.shutdownNow();
            image.setImageDrawable(null);
            if (!approved) cancelled.run();
        });
    }

    void show() {
        dialog.show();
        int height = Math.round(activity.getResources().getDisplayMetrics().heightPixels * 0.85f);
        dialog.getWindow().setLayout(ViewGroup.LayoutParams.MATCH_PARENT, height);
        load(0);
    }

    void dismiss() {
        dialog.dismiss();
    }

    private void load(int index) {
        previous.setEnabled(false);
        next.setEnabled(false);
        Button confirm = dialog.getButton(AlertDialog.BUTTON_POSITIVE);
        if (confirm != null) confirm.setEnabled(false);
        status.setText("Loading…");
        worker.execute(() -> {
            try (PdfRenderer renderer = openRenderer();
                 PdfRenderer.Page page = renderer.openPage(index)) {
                int count = renderer.getPageCount();
                double scale = 1600.0 / Math.max(page.getWidth(), page.getHeight());
                Bitmap bitmap = Bitmap.createBitmap(
                    Math.max(1, (int) (page.getWidth() * scale)),
                    Math.max(1, (int) (page.getHeight() * scale)), Bitmap.Config.ARGB_8888);
                bitmap.eraseColor(Color.WHITE);
                page.render(bitmap, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY);
                activity.runOnUiThread(() -> {
                    if (!dialog.isShowing()) {
                        bitmap.recycle();
                        return;
                    }
                    pageIndex = index;
                    image.setImageBitmap(bitmap);
                    status.setText((index + 1) + " / " + count);
                    previous.setEnabled(index > 0);
                    next.setEnabled(index + 1 < count);
                    if (confirm != null) confirm.setEnabled(true);
                });
            } catch (IOException | RuntimeException e) {
                activity.runOnUiThread(() -> {
                    if (dialog.isShowing()) status.setText("This PDF could not be previewed.");
                });
            }
        });
    }

    private PdfRenderer openRenderer() throws IOException {
        ParcelFileDescriptor descriptor = activity.getContentResolver().openFileDescriptor(uri, "r");
        if (descriptor == null) throw new IOException();
        try {
            return new PdfRenderer(descriptor);
        } catch (IOException | RuntimeException e) {
            descriptor.close();
            throw e;
        }
    }
}
