import Capacitor
import Foundation

final class MMKViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(StoreTransport())
    }
}

private final class NoRedirects: NSObject, URLSessionTaskDelegate, @unchecked Sendable {
    func urlSession(_ session: URLSession, task: URLSessionTask,
                    willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest,
                    completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}

@objc(StoreTransport)
final class StoreTransport: CAPPlugin, CAPBridgedPlugin {
    let identifier = "StoreTransport"
    let jsName = "StoreTransport"
    let pluginMethods: [CAPPluginMethod] = [CAPPluginMethod(name: "request", returnType: CAPPluginReturnPromise)]

    private static let origin = "https://mmkenterprises.in"
    private lazy var session: URLSession = {
        let config = URLSessionConfiguration.default
        config.urlCache = nil
        config.requestCachePolicy = .reloadIgnoringLocalCacheData
        config.httpCookieStorage = .shared
        config.httpShouldSetCookies = true
        return URLSession(configuration: config, delegate: NoRedirects(), delegateQueue: nil)
    }()

    @objc func request(_ call: CAPPluginCall) {
        guard let value = call.getString("url"), let url = URL(string: value),
              url.scheme == "https", url.host == "mmkenterprises.in",
              url.user == nil, url.password == nil, url.port == nil,
              ["/api/", "/catalogues/", "/media/"].contains(where: { url.path.hasPrefix($0) }),
              let method = call.getString("method"), ["GET", "POST", "PUT"].contains(method) else {
            call.reject("Unsupported store request.")
            return
        }

        var request = URLRequest(url: url)
        request.httpMethod = method
        request.timeoutInterval = TimeInterval(call.getInt("readTimeout") ?? 18000) / 1000
        if let headers = call.getObject("headers") {
            for (field, value) in headers {
                if let text = value as? String,
                   ["accept", "content-type", "x-mmk-csrf"].contains(field.lowercased()) {
                    request.setValue(text, forHTTPHeaderField: field)
                }
            }
        }
        if method != "GET" {
            request.setValue(Self.origin, forHTTPHeaderField: "Origin")
            if call.getString("dataType") == "file" {
                guard let raw = call.getString("data"), let bytes = Data(base64Encoded: raw) else {
                    call.reject("Invalid file.")
                    return
                }
                request.httpBody = bytes
            } else if let data = call.getObject("data") {
                do { request.httpBody = try JSONSerialization.data(withJSONObject: data) }
                catch { call.reject("Invalid request data."); return }
            }
        }

        let binary = call.getString("responseType") == "arraybuffer"
        session.dataTask(with: request) { data, response, error in
            guard error == nil, let response = response as? HTTPURLResponse else {
                call.reject("Connection interrupted. Please try again.")
                return
            }
            var headers: [String: String] = [:]
            for field in ["Content-Type", "Location"] {
                headers[field] = response.value(forHTTPHeaderField: field)
            }
            let bytes = data ?? Data()
            let body: Any
            if binary && (200..<300).contains(response.statusCode) {
                body = bytes.base64EncodedString()
            } else {
                body = (try? JSONSerialization.jsonObject(with: bytes)) ?? [:]
            }
            call.resolve(["status": response.statusCode, "data": body, "headers": headers])
        }.resume()
    }
}
