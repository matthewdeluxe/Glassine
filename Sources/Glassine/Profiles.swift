import Foundation

/// Something a tab can run.
struct Profile: Equatable {
    var name: String
    var command: String
    var args: [String] = []
    var cwd: String?
    /// The account's own shell: its tabs are titled by folder, and close when it exits.
    var isLoginShell = false
}

enum Profiles {
    /// The account's login shell, unless the automated test names another.
    static let loginShell: Profile = {
        let environment = ProcessInfo.processInfo.environment
        var path = environment["GLASSINE_SHELL"]
        if path == nil, let entry = getpwuid(getuid()) { path = String(cString: entry.pointee.pw_shell) }
        let command = path ?? environment["SHELL"] ?? "/bin/zsh"
        return Profile(name: (command as NSString).lastPathComponent, command: command, isLoginShell: true)
    }()

    static func sshHosts(_ text: String) -> [String] {
        var hosts: [String] = []
        for line in text.split(whereSeparator: \.isNewline) {
            let words = line.split { $0 == " " || $0 == "\t" || $0 == "=" }.map(String.init)
            guard words.first?.lowercased() == "host" else { continue }
            // Patterns are not hosts, and a leading "-" would be read by ssh as an option.
            for host in words.dropFirst() where !hosts.contains(host)
                && host.range(of: "^[A-Za-z0-9_.@][A-Za-z0-9_.@:-]*$", options: .regularExpression) != nil {
                hosts.append(host)
            }
        }
        return hosts
    }

    private static var sshConfig: String {
        let environment = ProcessInfo.processInfo.environment
        // The automated test never reads the real file.
        if environment["GLASSINE_SMOKE"] != nil { return environment["GLASSINE_SSH_CONFIG"] ?? "" }
        return NSHomeDirectory() + "/.ssh/config"
    }

    /// The login shell, the hosts in `~/.ssh/config`, then `config.toml` entries, which replace any of the same name.
    static func all(_ config: Config) -> [Profile] {
        var list = [loginShell]
        if config.values["ssh_hosts"] as? Bool ?? true, let text = try? String(contentsOfFile: sshConfig, encoding: .utf8) {
            list += sshHosts(text).map { Profile(name: "SSH: \($0)", command: "/usr/bin/ssh", args: [$0]) }
        }
        for custom in config.profiles {
            var command = custom.command, args = custom.args
            if !command.contains("/") {
                // Found through the shell's PATH, which an app started from Finder does not have.
                args = ["-l", "-c", "exec \"$0\" \"$@\"", command] + args
                command = "/bin/zsh"
            }
            let made = Profile(name: custom.name, command: command, args: args,
                               cwd: custom.cwd.map { ($0 as NSString).expandingTildeInPath })
            if let index = list.firstIndex(where: { $0.name == made.name }) { list[index] = made } else { list.append(made) }
        }
        return list
    }
}
