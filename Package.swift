// swift-tools-version:6.2
import PackageDescription

let package = Package(
    name: "Glassine",
    platforms: [.macOS(.v13)],
    dependencies: [.package(url: "https://github.com/migueldeicaza/SwiftTerm", exact: "1.99.8")],
    targets: [.executableTarget(name: "Glassine", dependencies: [.product(name: "SwiftTerm", package: "SwiftTerm")])],
    swiftLanguageModes: [.v5]
)
