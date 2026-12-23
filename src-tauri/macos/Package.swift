// swift-tools-version: 6.0
import PackageDescription

// Build only the local UI sources. No Agent, plug-ins or network dependencies.
let package = Package(
    name: "StudioIsland",
    platforms: [.macOS(.v13)],
    products: [.library(name: "StudioIsland", type: .static, targets: ["StudioIsland"])],
    targets: [
        .target(name: "DynamicNotchKit", path: "Vendor/DynamicNotchKit/Sources",
                swiftSettings: [.swiftLanguageMode(.v6)]),
        .target(name: "VibeBar", dependencies: ["DynamicNotchKit"],
                swiftSettings: [.swiftLanguageMode(.v5)]),
        .testTarget(name: "VibeBarTests", dependencies: ["VibeBar"],
                    swiftSettings: [.swiftLanguageMode(.v5)]),
        .target(name: "StudioIsland", dependencies: ["VibeBar"], path: "Bridge",
                swiftSettings: [.swiftLanguageMode(.v5)])
    ]
)
