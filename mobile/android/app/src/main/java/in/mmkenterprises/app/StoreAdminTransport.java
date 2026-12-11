package in.mmkenterprises.app;

import android.util.Base64;
import android.webkit.CookieManager;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.TimeUnit;
import okhttp3.Call;
import okhttp3.Callback;
import okhttp3.HttpUrl;
import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.Response;
import okhttp3.ResponseBody;

@CapacitorPlugin(name = "StoreAdminTransport")
public class StoreAdminTransport extends Plugin {
    private static final String ORIGIN = "https://mmkenterprises.in";
    private static final String SESSION_COOKIE = "__Host-mmk_admin=";
    private final OkHttpClient client = new OkHttpClient.Builder()
        .followRedirects(false)
        .followSslRedirects(false)
        .retryOnConnectionFailure(false)
        .callTimeout(18, TimeUnit.SECONDS)
        .build();
    private final OkHttpClient workspaceClient = client.newBuilder()
        .callTimeout(40, TimeUnit.SECONDS)
        .build();
    private final OkHttpClient documentClient = client.newBuilder()
        .callTimeout(60, TimeUnit.SECONDS)
        .build();

    @PluginMethod
    public void request(PluginCall call) {
        HttpUrl url = HttpUrl.parse(call.getString("url", ""));
        String method = call.getString("method", "GET");
        if (url == null || !url.isHttps() || !url.host().equals("mmkenterprises.in") ||
            url.port() != 443 || !url.username().isEmpty() || !url.password().isEmpty() ||
            !url.encodedPath().startsWith("/api/admin/") ||
            !("GET".equals(method) || "POST".equals(method) || "PUT".equals(method))) {
            call.reject("Unsupported store management request.");
            return;
        }

        CookieManager cookies = CookieManager.getInstance();
        boolean binary = "arraybuffer".equals(call.getString("responseType"));
        Request.Builder request = new Request.Builder().url(url).header("Accept", binary ? "*/*" : "application/json");
        String stored = cookies.getCookie(url.toString());
        if (stored != null) {
            for (String value : stored.split(";")) {
                String cookie = value.trim();
                if (cookie.startsWith(SESSION_COOKIE)) {
                    request.header("Cookie", cookie);
                    break;
                }
            }
        }
        boolean upload = "file".equals(call.getString("dataType"));
        if (!"GET".equals(method)) {
            JSObject headers = call.getObject("headers", new JSObject());
            String csrf = headers.getString("X-MMK-CSRF");
            if (csrf != null) request.header("X-MMK-CSRF", csrf);
            request.header("Origin", ORIGIN);
            String contentType = headers.getString("Content-Type", "application/json");
            try {
                byte[] bytes = upload
                    ? Base64.decode(call.getString("data", ""), Base64.DEFAULT)
                    : call.getObject("data", new JSObject()).toString().getBytes(StandardCharsets.UTF_8);
                request.method(method, RequestBody.create(bytes, MediaType.parse(contentType)));
            } catch (IllegalArgumentException error) {
                call.reject("Invalid store request data.");
                return;
            }
        }

        boolean workspace = "GET".equals(method) && !url.encodedPath().startsWith("/api/admin/auth/");
        OkHttpClient connection = upload || binary ? documentClient : workspace ? workspaceClient : client;
        connection.newCall(request.build()).enqueue(new Callback() {
            @Override
            public void onFailure(Call request, IOException error) {
                call.reject("Could not connect to Store Manager.");
            }

            @Override
            public void onResponse(Call request, Response response) {
                try (Response result = response) {
                    for (String value : result.headers("Set-Cookie")) {
                        if (value.startsWith(SESSION_COOKIE)) {
                            cookies.setCookie(url.toString(), value);
                            cookies.flush();
                        }
                    }
                    JSObject headers = new JSObject();
                    headers.put("Content-Type", result.header("Content-Type"));
                    headers.put("Location", result.header("Location"));
                    JSObject message = new JSObject();
                    message.put("status", result.code());
                    message.put("headers", headers);
                    ResponseBody body = result.body();
                    if (binary && result.isSuccessful() && body != null) {
                        message.put("data", Base64.encodeToString(body.bytes(), Base64.NO_WRAP));
                    } else {
                        message.put("data", body == null ? "" : body.string());
                    }
                    call.resolve(message);
                } catch (IOException error) {
                    call.reject("Could not read the Store Manager response.");
                }
            }
        });
    }
}
