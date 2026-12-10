import Foundation
import Security

/// Guarda la sesión del reloj en el llavero (no en UserDefaults).
enum Keychain {
  private static let service = "org.ironfitclub.app.watch"

  private static func base(_ key: String) -> [String: Any] {
    [
      kSecClass as String: kSecClassGenericPassword,
      kSecAttrService as String: service,
      kSecAttrAccount as String: key,
    ]
  }

  static func read(_ key: String) -> Data? {
    var query = base(key)
    query[kSecReturnData as String] = true
    query[kSecMatchLimit as String] = kSecMatchLimitOne
    var item: CFTypeRef?
    guard SecItemCopyMatching(query as CFDictionary, &item) == errSecSuccess else { return nil }
    return item as? Data
  }

  static func write(_ key: String, _ data: Data) {
    SecItemDelete(base(key) as CFDictionary)
    var add = base(key)
    add[kSecValueData as String] = data
    add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlock
    SecItemAdd(add as CFDictionary, nil)
  }

  static func delete(_ key: String) {
    SecItemDelete(base(key) as CFDictionary)
  }
}
