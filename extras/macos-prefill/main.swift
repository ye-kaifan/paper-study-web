import AppKit
import ApplicationServices

// One LaunchServices invocation per click. No clipboard, keystrokes, background
// monitoring or UI scripting of system settings. stdout contains a status only.
enum Destination: String, Decodable {
    case gemini, antigravity
    var bundle: String {
        self == .gemini ? "com.google.GeminiMacOS" : "com.google.antigravity"
    }
}

struct Request: Decodable {
    let target: Destination
    let prompt: String
    let expires: Double
    var valid: Bool {
        let remaining = expires - Date().timeIntervalSince1970
        return remaining > 0 && remaining <= 8 && !prompt.isEmpty && prompt.utf8.count <= 131072
    }
}

func attribute(_ element: AXUIElement, _ key: String) -> CFTypeRef? {
    var value: CFTypeRef?
    guard AXUIElementCopyAttributeValue(element, key as CFString, &value) == .success else { return nil }
    return value
}

func text(_ element: AXUIElement, _ key: String) -> String? {
    attribute(element, key) as? String
}

func elements(_ element: AXUIElement, _ key: String) -> [AXUIElement] {
    attribute(element, key) as? [AXUIElement] ?? []
}

func isComposer(_ element: AXUIElement, _ target: Destination) -> Bool {
    guard text(element, "AXRole") == "AXTextArea",
          let label = text(element, "AXDescription") else { return false }
    return target == .gemini ? ["分配任务", "Assign a task", "Assign task"].contains(label)
                            : ["Message input", "消息输入框"].contains(label)
}

// Gemini can have a separate settings window. Never guess between two tasks.
// Electron may stop reporting focus while the reader is in front.
func composer(_ root: AXUIElement, _ target: Destination) -> AXUIElement? {
    let windows = elements(root, "AXWindows")
    if target == .antigravity {
        guard windows.count == 1 else { return nil }
        if let focus = attribute(root, "AXFocusedUIElement"), CFGetTypeID(focus) == AXUIElementGetTypeID() {
            let box = focus as! AXUIElement
            if isComposer(box, target) { return box }
        }
    }
    var boxes: [AXUIElement] = []
    func visit(_ node: AXUIElement, _ depth: Int) {
        guard depth < 55, boxes.count < 2, let role = text(node, "AXRole") else { return }
        if role == "AXTextArea" {
            if isComposer(node, target) { boxes.append(node) }
            return
        }
        if ["AXStaticText", "AXImage", "AXButton", "AXMenuBar", "AXPopUpButton"].contains(role) { return }
        for child in elements(node, "AXChildren") { visit(child, depth + 1) }
    }
    for window in windows { visit(window, 0) }
    return boxes.count == 1 ? boxes.first : nil
}

func isNewTask(_ box: AXUIElement) -> Bool {
    guard let window = attribute(box, "AXWindow"), CFGetTypeID(window) == AXUIElementGetTypeID(),
          let title = text(window as! AXUIElement, "AXTitle") else { return false }
    return ["Gemini - 新对话", "Gemini - New chat", "Gemini - New Chat"].contains(title)
}

func emptyState(_ box: AXUIElement) -> String {
    guard let count = attribute(box, "AXNumberOfCharacters") as? Int else { return "unknown" }
    // Even spaces or a partially composed message belong to the reader.
    if count > 0 { return "occupied" }
    guard count == 0, text(box, "AXValue") == "",
          attribute(box, "AXEnabled") as? Bool != false else { return "unknown" }
    return "empty"
}

func prefill(_ request: Request) -> String {
    guard request.valid else { return "expired" }
    guard AXIsProcessTrusted() else { return "permission" }
    let target = request.target
    let apps = NSRunningApplication.runningApplications(withBundleIdentifier: target.bundle)
    guard apps.count == 1, let app = apps.first else { return apps.isEmpty ? "closed" : "unknown" }
    let root = AXUIElementCreateApplication(app.processIdentifier)
    AXUIElementSetMessagingTimeout(root, 0.35)
    guard let box = composer(root, target) else { return "prepare" }
    let state = emptyState(box)
    guard state == "empty" else { return state }
    if target == .gemini && !isNewTask(box) { return "prepare" }

    if target == .gemini {
        // Insert only at a zero-length caret in a verified new task. Never set
        // AXValue or clear the field. Gemini may ignore a repeated prefill URL.
        var writable: DarwinBoolean = false
        guard AXUIElementIsAttributeSettable(box, "AXSelectedText" as CFString, &writable) == .success,
              writable.boolValue, let selection = attribute(box, "AXSelectedTextRange"),
              CFGetTypeID(selection) == AXValueGetTypeID() else { return "unknown" }
        var caret = CFRange()
        guard AXValueGetValue(selection as! AXValue, .cfRange, &caret),
              caret.location == 0, caret.length == 0, isNewTask(box),
              isComposer(box, target), request.valid else { return "prepare" }
        let before = emptyState(box)
        guard before == "empty" else { return before }
        #if PROBE
        return "empty"
        #else
        guard AXUIElementSetAttributeValue(box, "AXSelectedText" as CFString,
                                          request.prompt as CFString) == .success else { return "unverified" }
        app.activate()
        #endif
    } else {
        // Antigravity's URL opens a new draft. Never edit the active thread.
        guard let url = app.bundleURL, var link = URLComponents(string: "antigravity://open") else { return "unknown" }
        link.queryItems = [URLQueryItem(name: "prompt", value: request.prompt),
                           URLQueryItem(name: "readerAttempt", value: UUID().uuidString)]
        link.percentEncodedQuery = link.percentEncodedQuery?.replacingOccurrences(of: "+", with: "%2B")
        guard let destination = link.url, request.valid,
              isComposer(box, target) else { return "prepare" }
        let before = emptyState(box)
        guard before == "empty" else { return before }
        #if PROBE
        return "empty"
        #else
        NSWorkspace.shared.open([destination], withApplicationAt: url,
                                configuration: NSWorkspace.OpenConfiguration(), completionHandler: nil)
        #endif
    }
    #if !PROBE
    let expected = request.prompt.trimmingCharacters(in: .newlines)
    let deadline = min(request.expires + 1, Date().timeIntervalSince1970 + 2.4)
    repeat {
        RunLoop.current.run(until: Date(timeIntervalSinceNow: 0.1))
        if let current = target == .gemini ? box : composer(root, target),
           let value = text(current, "AXValue"), value.trimmingCharacters(in: .newlines) == expected {
            return "filled"
        }
    } while Date().timeIntervalSince1970 < deadline
    return "unverified"
    #endif
}

func run() -> String {
    if CommandLine.arguments.count == 1 || CommandLine.arguments.dropFirst().first == "permission" {
        let options = [kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String: true]
        return AXIsProcessTrustedWithOptions(options as CFDictionary) ? "ready" : "permission"
    }
    guard CommandLine.arguments.dropFirst().first == "prefill",
          let executable = Bundle.main.executableURL,
          let lock = try? FileHandle(forReadingFrom: executable) else { return "unknown" }
    defer { try? lock.close() }
    guard flock(lock.fileDescriptor, LOCK_EX | LOCK_NB) == 0 else { return "busy" }
    let data = FileHandle.standardInput.readDataToEndOfFile()
    guard let request = try? JSONDecoder().decode(Request.self, from: data) else { return "unknown" }
    return prefill(request)
}

print(run())
