import ExpoModulesCore

/// What iOS holds for a file or a folder, read back from the disk.
struct StoredProtection: Record {
  @Field var protection: String?
  @Field var excludedFromBackup: Bool = false
  @Field var simulator: Bool = false
}

/// The two values expo-file-system cannot set. It knows nothing of what the files are.
public final class FileProtectionModule: Module {
  public func definition() -> ModuleDefinition {
    Name("WerkFlowFileProtection")

    // `completeUntilFirstUserAuthentication` is the strongest class whose file can be opened while the
    // phone is locked, which a transfer that goes on without the app must do. New files take the class
    // of their folder. iOS leaves everything in an excluded folder out of its backups.
    AsyncFunction("protect") { (url: URL) in
      try FileManager.default.setAttributes(
        [.protectionKey: FileProtectionType.completeUntilFirstUserAuthentication],
        ofItemAtPath: url.path
      )
      var values = URLResourceValues()
      values.isExcludedFromBackup = true
      var item = url
      try item.setResourceValues(values)
    }

    AsyncFunction("read") { (url: URL) -> StoredProtection in
      let attributes = try FileManager.default.attributesOfItem(atPath: url.path)
      let values = try url.resourceValues(forKeys: [.isExcludedFromBackupKey])
      let stored = StoredProtection()
      stored.protection = (attributes[.protectionKey] as? FileProtectionType)?.rawValue
      stored.excludedFromBackup = values.isExcludedFromBackup ?? false
      #if targetEnvironment(simulator)
        stored.simulator = true
      #endif
      return stored
    }
  }
}
