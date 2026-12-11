# The one rule both design-preview guards (lockfile-foreign-packages.sh and
# manifest-foreign-packages.sh) apply to a dependency spec. It is an allow-list: a spec is a
# registry spec only when it is text and one of
#   (a) a semver range, or the empty string: comparators (<, <=, >, >=, =, ~, ~>, ^), hyphen
#       ranges, "||", x/X/* wildcards, pre-release and build parts, an optional leading "v" or
#       "=", joined by spaces;
#   (b) a dist-tag: a letter or digit followed by letters, digits, ".", "_" and "-", and not
#       ending in .tgz, .tar or .tar.gz (npm reads such a name as a tarball file);
#   (c) an "npm:" alias: npm:<package name>@<(a) or (b)>, where the package name is a plain or
#       scoped npm name.
# Nothing else is: no ":" outside the alias prefix, no "/" outside the alias's scope, no "@"
# outside the alias's separators, no "#", no whitespace other than a space inside a range, no
# control character. Every spec npm resolves to git, a gist, GitHub shorthand, a URL, a tarball, a
# file, a link, a directory or a workspace contains one of those, so it is refused.
#
# Used with: jq -L <this directory> 'include "registry-spec"; ...'

def registry_range_pattern:
  "[0-9]+|[xX*]" as $xr
  | "[=v]*(\($xr))([.](\($xr))([.](\($xr))(-[0-9A-Za-z.-]+)?([+][0-9A-Za-z.-]+)?)?)?" as $partial
  | "(<=|>=|<|>|=|~>|~|\\^)? *\($partial)" as $comparator
  | "(\($partial) +- +\($partial)|\($comparator)( +\($comparator))*)" as $set
  | "\\A *(\($set))?( *[|][|] *(\($set))?)* *\\z";

def registry_tag_pattern: "\\A[A-Za-z0-9][A-Za-z0-9._-]*\\z";

# Letters of either case: the registry still serves packages published under mixed-case names.
def package_name_pattern: "(@[A-Za-z0-9][A-Za-z0-9._~-]*/)?[A-Za-z0-9][A-Za-z0-9._~-]*";

# The range or dist-tag part of a spec, without an alias.
def registry_version_spec:
  type == "string"
  and (test(registry_range_pattern)
       or (test(registry_tag_pattern) and (test("[.](tgz|tar|tar[.]gz)\\z"; "i") | not)));

# true when the spec is a registry spec under the rule above.
def registry_spec:
  type == "string"
  and (registry_version_spec
       or (capture("\\Anpm:(?<name>\(package_name_pattern))@(?<version>.*)\\z")? // null
           | . != null and (.version | registry_version_spec)));

# The repository's own portal packages, each by its name and the one path a portal's webui links it
# from. They are not on the registry: npm links each in as a symlink to that directory of the
# checkout, which the design build reads anyway. Only this exact name and path pair is accepted; any
# other file:, link: or path spec stays refused.
def repo_package_dirs: {
  "@basic-data-infrastructure/core-ui": "../../../../bdi-core/portal-shared",
  "@basic-data-infrastructure/participant-portal": "../../../../bdi-core/portal-participant",
  "@basic-data-infrastructure/admin-portal": "../../../../bdi-core/portal-admin"
};

# true when the spec links $name in from its own directory under repo_package_dirs.
def repo_link_spec($name):
  type == "string" and ((repo_package_dirs[$name] // null) as $dir | $dir != null and . == "file:" + $dir);
