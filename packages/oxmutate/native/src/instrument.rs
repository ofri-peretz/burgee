//! Mutant generation and placement on oxc's AST, emitted as span edits.

use oxc_allocator::Allocator;
use oxc_ast::ast::{
    Argument, ArrowFunctionBody, ArrowFunctionExpression, BindingPattern, ChainElement, ClassElement, Expression,
    FormalParameter, FunctionType, MethodDefinitionKind, PropertyKey, PropertyKind,
};
use oxc_ast::AstKind;
use oxc_ast_visit::Visit;
use oxc_parser::{ParseOptions, Parser};
use oxc_span::{GetSpan, SourceType, Span};
use oxc_syntax::operator::{
    AssignmentOperator, BinaryOperator, LogicalOperator, UnaryOperator, UpdateOperator,
};

use crate::regex::{is_valid, js_string, regex_mutants};
use crate::stable_id::stable_id;

/// The runtime namespace and helper names the instrumented code calls. The runner owns the other
/// end of this contract (`src/runtime.ts`).
pub const NAMESPACE: &str = "__oxmutate__";

fn header(namespace: &str) -> String {
    format!(
        "// @ts-nocheck\n\
function oxmNS() {{ var g = globalThis; var ns = g.{namespace} || (g.{namespace} = {{}}); if (ns.activeMutant === undefined && g.process && g.process.env && g.process.env.__OXMUTATE_ACTIVE_MUTANT__) {{ ns.activeMutant = g.process.env.__OXMUTATE_ACTIVE_MUTANT__; }} if (ns.trackReads === undefined) {{ ns.trackReads = !!(g.process && g.process.env && g.process.env.__OXMUTATE_TRACK_READS__); }} oxmNS = function () {{ return ns; }}; return ns; }}\n\
function oxmCov() {{ var ns = oxmNS(); var cov = ns.mutantCoverage || (ns.mutantCoverage = {{ static: {{}}, perTest: {{}} }}); var c = cov.static; if (ns.currentTestId) {{ c = cov.perTest[ns.currentTestId] || (cov.perTest[ns.currentTestId] = {{}}); }} for (var i = 0; i < arguments.length; i++) {{ c[arguments[i]] = (c[arguments[i]] || 0) + 1; }} }}\n\
function oxmAct(id) {{ var ns = oxmNS(); if (ns.activeMutant === id) {{ if (ns.hitCount !== undefined && ++ns.hitCount > ns.hitLimit) {{ throw new Error('oxmutate: Hit count limit reached (' + ns.hitCount + ')'); }} return true; }} return ns.activeGroup !== undefined && ns.activeGroup[id] === true; }}\n\
function oxmRead(ids) {{ var ns = oxmNS(); var r = ns.readCoverage || (ns.readCoverage = {{ static: {{}}, perTest: {{}} }}); var c = r.static; if (ns.currentTestId) {{ c = r.perTest[ns.currentTestId] || (r.perTest[ns.currentTestId] = {{}}); }} for (var i = 0; i < ids.length; i++) {{ c[ids[i]] = 1; }} }}\n\
function oxmTrack(o, keys) {{ if (!oxmNS().trackReads) {{ return o; }} var own = function (k) {{ return typeof k === 'string' && Object.prototype.hasOwnProperty.call(keys, k); }}; var all = function () {{ for (var k in keys) {{ if (own(k)) {{ oxmRead(keys[k]); }} }} }}; return new Proxy(o, {{ get: function (t, k, r) {{ if (own(k)) {{ oxmRead(keys[k]); }} return Reflect.get(t, k, r); }}, has: function (t, k) {{ if (own(k)) {{ oxmRead(keys[k]); }} return Reflect.has(t, k); }}, getOwnPropertyDescriptor: function (t, k) {{ if (own(k)) {{ oxmRead(keys[k]); }} return Reflect.getOwnPropertyDescriptor(t, k); }}, ownKeys: function (t) {{ all(); return Reflect.ownKeys(t); }} }}); }}\n"
    )
}

#[derive(Debug, Clone, Default)]
pub struct Options {
    /// Reproduce Stryker 10.0.0's skips (code inside `as` casts and enums is never mutated).
    pub stryker_compat: bool,
    /// Stryker's `ignorers`, as data: subtrees whose mutants are reported as ignored and never
    /// placed in the instrumented code.
    pub ignore: Vec<IgnoreRule>,
}

/// One ignore rule. Stryker's ignorers are code (`shouldIgnore(path)`); here a rule is data the
/// core applies, so a config file or an agent can write one.
///
/// `call` is a glob over a call's callee, matched against the callee's source text with every
/// whitespace character removed and `?.` read as `.` (so `logger?.debug` and `logger.debug?.()`
/// both match `logger.debug`). The whole callee must match. `*` matches any run of characters
/// other than `.` (one segment, possibly empty), `**` any run including `.`; every other
/// character matches itself. So `console.*` matches `console.log` and `console.error` but not
/// `console.log.bind`; `**.debug` matches `logger.debug` and `this.log.debug`; `debug` matches
/// only a bare `debug(…)`. A computed callee (`console['log']`) matches only its own text.
///
/// A rule matches a CallExpression, optional calls included (`a?.b()`), never a `new`
/// expression or a tagged template. When the call is a statement of its own
/// (`console.log(x);`), the ignored subtree is the statement, so its CallExpression mutant (the
/// statement emptied to `;`) is ignored too, as Stryker's documented `console` ignorer does.
#[derive(Debug, Clone, Default)]
pub struct IgnoreRule {
    pub call: String,
    /// Reported as the ignored mutants' reason; defaults to `ignored by rule call: <call>`.
    pub reason: Option<String>,
}

impl IgnoreRule {
    fn matches(&self, callee: &str) -> bool {
        let pattern: String = self.call.chars().filter(|c| !c.is_whitespace()).collect();
        glob(pattern.as_bytes(), normalize_callee(callee).as_bytes())
    }

    fn reason(&self) -> String {
        self.reason.clone().unwrap_or_else(|| format!("ignored by rule call: {}", self.call))
    }
}

fn normalize_callee(text: &str) -> String {
    text.chars().filter(|c| !c.is_whitespace()).collect::<String>().replace("?.", ".")
}

fn glob(p: &[u8], t: &[u8]) -> bool {
    match p {
        [] => t.is_empty(),
        [b'*', b'*', rest @ ..] => (0..=t.len()).any(|i| glob(rest, &t[i..])),
        [b'*', rest @ ..] => {
            let run = t.iter().position(|&c| c == b'.').unwrap_or(t.len());
            (0..=run).any(|i| glob(rest, &t[i..]))
        }
        [c, rest @ ..] => t.first() == Some(c) && glob(rest, &t[1..]),
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Position {
    /// 1-based.
    pub line: u32,
    /// 1-based, in UTF-16 code units (what JavaScript and Stryker's report count).
    pub column: u32,
}

#[derive(Debug, Clone)]
pub struct Mutant {
    pub id: String,
    pub mutator_name: &'static str,
    pub replacement: String,
    pub start: Position,
    pub end: Position,
    /// Set when an ignore rule covers the mutant: Stryker's `Ignored` status with this as its
    /// `statusReason`. An ignored mutant has the id it would have unignored, and no switch in the
    /// instrumented code.
    pub ignored: Option<String>,
    /// The innermost module-level object or array literal holding this mutant reports reads of
    /// the property it sits in (`oxmTrack`), so a tracking dry run can say which tests read it.
    /// `false`: nothing narrows it, and every file that loads the module can see it.
    pub tracked: bool,
}

#[derive(Debug)]
pub struct Instrumented {
    /// `None` when the file has no placed mutants, i.e. none or all ignored (it is left untouched).
    pub code: Option<String>,
    pub mutants: Vec<Mutant>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Placer {
    Expression,
    Statement,
    SwitchCase,
    /// Not a mutant host: wraps a module-level literal in `oxmTrack(literal, keys)`.
    Track,
}

struct Placement {
    placer: Placer,
    span: Span,
    depth: usize,
    /// The block's braces are part of its span (BlockStatement, FunctionBody).
    block: bool,
    /// `const NAME = <this>`: wrapped originals keep `NAME` as their `.name` (Stryker's
    /// nameIfAnonymous).
    name_for: Option<String>,
    /// SwitchCase: byte offset just after the case's `:`.
    case_colon: Option<u32>,
    mutants: Vec<usize>,
    /// Track: each property's key as JavaScript reads it, and the span of its value.
    keys: Vec<(String, Span)>,
    /// Track: per key, the ids of the mutants this literal is the innermost tracker of.
    tracked: Vec<Vec<String>>,
}

struct Raw {
    mutator_name: &'static str,
    replacement: String,
    node: Span,
    host: usize,
    owner: u32,
    dropped: bool,
    ignored: Option<String>,
}

struct Frame<'a> {
    kind: AstKind<'a>,
    id: u32,
    placement: Option<usize>,
    mutants_before: usize,
    skipped: bool,
}

struct Collector<'a> {
    src: &'a str,
    options: &'a Options,
    stack: Vec<Frame<'a>>,
    skip_depth: usize,
    /// The frame id of the outermost node an ignore rule matched, and the rule's reason. Like
    /// Stryker's IgnorerBookkeeper, a match inside an ignored subtree does not replace it.
    ignored: Option<(u32, String)>,
    placements: Vec<Placement>,
    mutants: Vec<Raw>,
    next_id: u32,
    /// Where each expression statement starts: see `Emitter::statement_starts`.
    statement_starts: std::collections::HashSet<u32>,
}

// ── Node classes ───────────────────────────────────────────────────────────────────────────────

fn is_type_node(kind: &AstKind<'_>, options: &Options) -> bool {
    use AstKind as K;
    match kind {
        K::TSTypeAnnotation(_) | K::TSLiteralType(_) | K::TSConditionalType(_) | K::TSUnionType(_)
        | K::TSIntersectionType(_) | K::TSParenthesizedType(_) | K::TSTypeOperator(_)
        | K::TSArrayType(_) | K::TSIndexedAccessType(_) | K::TSTupleType(_)
        | K::TSNamedTupleMember(_) | K::TSOptionalType(_) | K::TSRestType(_) | K::TSAnyKeyword(_)
        | K::TSStringKeyword(_) | K::TSBooleanKeyword(_) | K::TSNumberKeyword(_)
        | K::TSNeverKeyword(_) | K::TSIntrinsicKeyword(_) | K::TSUnknownKeyword(_)
        | K::TSNullKeyword(_) | K::TSUndefinedKeyword(_) | K::TSVoidKeyword(_)
        | K::TSSymbolKeyword(_) | K::TSThisType(_) | K::TSObjectKeyword(_) | K::TSBigIntKeyword(_)
        | K::TSTypeReference(_) | K::TSQualifiedName(_) | K::TSTypeParameterInstantiation(_)
        | K::TSTypeParameter(_) | K::TSTypeParameterDeclaration(_) | K::TSTypeAliasDeclaration(_)
        | K::TSClassImplements(_) | K::TSInterfaceDeclaration(_) | K::TSInterfaceBody(_)
        | K::TSPropertySignature(_) | K::TSIndexSignature(_) | K::TSCallSignatureDeclaration(_)
        | K::TSMethodSignature(_) | K::TSConstructSignatureDeclaration(_)
        | K::TSIndexSignatureName(_) | K::TSInterfaceHeritage(_) | K::TSTypePredicate(_)
        | K::TSTypeLiteral(_) | K::TSInferType(_) | K::TSTypeQuery(_) | K::TSImportType(_)
        | K::TSImportTypeQualifiedName(_) | K::TSFunctionType(_) | K::TSConstructorType(_)
        | K::TSMappedType(_) | K::TSTemplateLiteralType(_) | K::TSThisParameter(_)
        | K::TSNamespaceExportDeclaration(_) | K::TSImportEqualsDeclaration(_)
        | K::ImportDeclaration(_) | K::Decorator(_) => true,
        K::TSAsExpression(_) | K::TSEnumDeclaration(_) => options.stryker_compat,
        K::Function(f) => f.declare || f.body.is_none(),
        K::Class(c) => c.declare,
        K::VariableDeclaration(v) => v.declare,
        _ => false,
    }
}

fn is_member(kind: &AstKind<'_>) -> bool {
    matches!(
        kind,
        AstKind::StaticMemberExpression(_)
            | AstKind::ComputedMemberExpression(_)
            | AstKind::PrivateFieldExpression(_)
    )
}

impl<'a> Collector<'a> {
    /// The reason of the first ignore rule that matches this node: a call by its callee, or an
    /// expression statement that is exactly such a call.
    fn ignore_reason(&self, kind: &AstKind<'a>) -> Option<String> {
        if self.options.ignore.is_empty() {
            return None;
        }
        let callee = match kind {
            AstKind::CallExpression(c) => c.callee.span(),
            AstKind::ExpressionStatement(s) => match &s.expression {
                Expression::CallExpression(c) => c.callee.span(),
                Expression::ChainExpression(c) => match &c.expression {
                    ChainElement::CallExpression(c) => c.callee.span(),
                    _ => return None,
                },
                _ => return None,
            },
            _ => return None,
        };
        let text = self.text(callee);
        self.options.ignore.iter().find(|r| r.matches(text)).map(IgnoreRule::reason)
    }

    /// Inside a function or class: a literal there is built per call, not once when the module loads.
    fn in_function(&self) -> bool {
        self.stack.iter().any(|f| matches!(f.kind, AstKind::Function(_) | AstKind::ArrowFunctionExpression(_) | AstKind::Class(_)))
    }

    fn parent(&self) -> Option<&AstKind<'a>> {
        self.stack.last().map(|f| &f.kind)
    }

    fn ancestor(&self, up: usize) -> Option<&AstKind<'a>> {
        self.stack.len().checked_sub(up + 1).and_then(|i| self.stack.get(i)).map(|f| &f.kind)
    }

    fn text(&self, span: Span) -> &'a str {
        &self.src[span.start as usize..span.end as usize]
    }

    /// Function and class *expressions* are expressions; a method's function is not (Babel's
    /// ClassMethod / ObjectMethod).
    fn is_expression(&self, kind: &AstKind<'a>) -> bool {
        use AstKind as K;
        match kind {
            K::Function(f) => {
                f.r#type == FunctionType::FunctionExpression
                    && !matches!(self.parent(), Some(K::MethodDefinition(_)))
                    && !matches!(self.parent(), Some(K::ObjectProperty(p)) if p.method || p.kind != PropertyKind::Init)
            }
            K::Class(c) => c.r#type == oxc_ast::ast::ClassType::ClassExpression,
            K::ArrayExpression(_) | K::ArrowFunctionExpression(_) | K::AssignmentExpression(_)
            | K::AwaitExpression(_) | K::BinaryExpression(_) | K::CallExpression(_)
            | K::ChainExpression(_) | K::ConditionalExpression(_) | K::ImportExpression(_)
            | K::StringLiteral(_) | K::BooleanLiteral(_) | K::NullLiteral(_) | K::NumericLiteral(_)
            | K::BigIntLiteral(_) | K::RegExpLiteral(_) | K::LogicalExpression(_)
            | K::StaticMemberExpression(_) | K::ComputedMemberExpression(_)
            | K::PrivateFieldExpression(_) | K::ImportMeta(_) | K::NewTarget(_)
            | K::NewExpression(_) | K::ObjectExpression(_) | K::SequenceExpression(_)
            | K::TaggedTemplateExpression(_) | K::TemplateLiteral(_) | K::ThisExpression(_)
            | K::UnaryExpression(_) | K::UpdateExpression(_) | K::YieldExpression(_)
            | K::IdentifierReference(_) | K::TSAsExpression(_) | K::TSSatisfiesExpression(_)
            | K::TSNonNullExpression(_) | K::TSTypeAssertion(_) | K::TSInstantiationExpression(_)
            | K::PrivateInExpression(_) | K::JSXElement(_) | K::JSXFragment(_) => true,
            _ => false,
        }
    }

    /// The function or arrow whose block body this is, if it is one.
    fn is_function_block(&self, kind: &AstKind<'a>) -> bool {
        matches!(kind, AstKind::FunctionBody(_))
            && matches!(self.parent(), Some(AstKind::Function(_)) | Some(AstKind::ArrowFunctionExpression(ArrowFunctionExpression { body: ArrowFunctionBody::FunctionBody(_), .. })))
    }

    fn is_statement(&self, kind: &AstKind<'a>) -> bool {
        use AstKind as K;
        match kind {
            K::Function(f) => f.r#type == FunctionType::FunctionDeclaration,
            K::Class(c) => c.r#type == oxc_ast::ast::ClassType::ClassDeclaration,
            K::BlockStatement(_) | K::BreakStatement(_) | K::ContinueStatement(_)
            | K::DebuggerStatement(_) | K::DoWhileStatement(_) | K::EmptyStatement(_)
            | K::ExpressionStatement(_) | K::ForInStatement(_) | K::ForOfStatement(_)
            | K::ForStatement(_) | K::IfStatement(_) | K::LabeledStatement(_)
            | K::ReturnStatement(_) | K::SwitchStatement(_) | K::ThrowStatement(_)
            | K::TryStatement(_) | K::WhileStatement(_) | K::WithStatement(_)
            | K::ExportNamedDeclaration(_) | K::ExportDefaultDeclaration(_)
            | K::ExportAllDeclaration(_) => true,
            K::VariableDeclaration(_) => !matches!(self.parent(), Some(K::ForStatement(_) | K::ForInStatement(_) | K::ForOfStatement(_))),
            _ => self.is_function_block(kind),
        }
    }

    // ── Placement (Stryker's three placers) ────────────────────────────────────────────────────

    fn can_place_expression(&self, kind: &AstKind<'a>, span: Span) -> bool {
        use AstKind as K;
        if !self.is_expression(kind) {
            return false;
        }
        let Some(parent) = self.parent() else { return false };
        match parent {
            K::ChainExpression(_) => return false, // the chain is placed, same span
            // A module specifier must stay a string literal.
            K::ImportDeclaration(_) | K::ExportNamedDeclaration(_) | K::ExportAllDeclaration(_) | K::ExportFromDeclaration(_)
            | K::ImportAttribute(_) | K::TSExternalModuleReference(_) | K::WithClause(_) => return false,
            K::ObjectProperty(p) if p.key.span() == span => return false,
            // A destructuring key and a string module export name (`export { a as 'b' }`) are
            // names, not expressions: wrapping one does not parse (controlroom ink/components.ts,
            // burgee yargs/v17-yargs.ts, 2026-10-27).
            K::BindingProperty(p) if p.key.span() == span => return false,
            K::ImportSpecifier(_) | K::ExportSpecifier(_) => return false,
            K::TaggedTemplateExpression(_) => return false,
            K::UnaryExpression(u) if u.operator == UnaryOperator::Delete => return false,
            K::AssignmentExpression(a) if a.left.span() == span => return false,
            K::UpdateExpression(_) => return false,
            _ => {}
        }
        let chain_like = is_member(kind)
            || matches!(kind, K::CallExpression(_) | K::TSNonNullExpression(_) | K::ChainExpression(_));
        if chain_like {
            let part_of_chain = match parent {
                K::ComputedMemberExpression(m) => m.expression.span() != span,
                K::StaticMemberExpression(_) | K::PrivateFieldExpression(_) => true,
                K::TSNonNullExpression(_) => true,
                K::CallExpression(c) => c.callee.span() == span,
                _ => false,
            };
            if part_of_chain {
                return false;
            }
        }
        true
    }

    fn placer_for(&self, kind: &AstKind<'a>, span: Span) -> Option<Placer> {
        if self.can_place_expression(kind, span) {
            Some(Placer::Expression)
        } else if self.is_statement(kind) {
            Some(Placer::Statement)
        } else if matches!(kind, AstKind::SwitchCase(_)) {
            Some(Placer::SwitchCase)
        } else {
            None
        }
    }

    fn name_for(&self, kind: &AstKind<'a>) -> Option<String> {
        let anonymous = match kind {
            AstKind::ArrowFunctionExpression(_) => true,
            AstKind::Function(f) => f.id.is_none(),
            AstKind::Class(c) => c.id.is_none(),
            _ => false,
        };
        if !anonymous {
            return None;
        }
        if let Some(AstKind::VariableDeclarator(d)) = self.parent() {
            if let BindingPattern::BindingIdentifier(id) = &d.id {
                return Some(id.name.to_string());
            }
        }
        None
    }

    // ── Mutators (Stryker 10.0.0 semantics) ────────────────────────────────────────────────────

    fn swap_operator(&self, node: Span, left: Span, right: Span, from: &str, to: &str) -> String {
        let between = &self.src[left.end as usize..right.start as usize];
        let at = between.find(from).unwrap_or(0);
        format!(
            "{}{}{}{}{}",
            &self.src[node.start as usize..left.end as usize],
            &between[..at],
            to,
            &between[at + from.len()..],
            &self.src[right.start as usize..node.end as usize]
        )
    }

    fn is_stringish(e: &Expression<'_>) -> bool {
        matches!(e, Expression::StringLiteral(_) | Expression::TemplateLiteral(_))
    }

    /// A number that is a runtime value: not an object or destructuring key, not a type.
    fn valid_numeric_parent(&self, span: Span) -> bool {
        use AstKind as K;
        match self.parent() {
            None => false,
            Some(K::TSLiteralType(_) | K::ImportAttribute(_) | K::TSEnumMember(_)) => false,
            Some(K::ObjectProperty(o)) => o.key.span() != span,
            Some(K::BindingProperty(o)) => o.key.span() != span,
            Some(K::PropertyDefinition(p)) => p.key.span() != span,
            Some(K::MethodDefinition(m)) => m.key.span() != span,
            Some(_) => true,
        }
    }

    fn valid_string_parent(&self, span: Span) -> bool {
        use AstKind as K;
        match self.parent() {
            None => false,
            Some(p) => match p {
                K::ImportDeclaration(_) | K::ExportNamedDeclaration(_) | K::ExportAllDeclaration(_)
                | K::ExportFromDeclaration(_) | K::ImportAttribute(_) | K::WithClause(_)
                | K::ExportDefaultDeclaration(_) | K::TSExternalModuleReference(_)
                | K::JSXAttribute(_) | K::ExpressionStatement(_) | K::Directive(_) | K::ImportExpression(_)
                | K::TSEnumMember(_) | K::TSExternalModuleDeclaration(_) | K::TSLiteralType(_) => false,
                K::ImportSpecifier(_) | K::ExportSpecifier(_) => false,
                K::ObjectProperty(o) => o.key.span() != span,
                K::BindingProperty(o) => o.key.span() != span,
                K::PropertyDefinition(o) => o.key.span() != span,
                K::MethodDefinition(o) => o.key.span() != span,
                K::CallExpression(c) => !matches!(&c.callee, Expression::Identifier(id) if id.name == "require" || id.name == "Symbol"),
                _ => true,
            },
        }
    }

    fn invalid_constructor_body(&self, span: Span) -> bool {
        // FunctionBody ← Function ← MethodDefinition(constructor) ← ClassBody
        let (Some(AstKind::Function(f)), Some(AstKind::MethodDefinition(m))) = (self.ancestor(0), self.ancestor(1)) else {
            return false;
        };
        if m.kind != MethodDefinitionKind::Constructor {
            return false;
        }
        let ts_params = f.params.items.iter().any(|p: &FormalParameter<'_>| p.accessibility.is_some() || p.readonly || p.r#override);
        let initialized = matches!(self.ancestor(2), Some(AstKind::ClassBody(b)) if b.body.iter().any(|e| matches!(e, ClassElement::PropertyDefinition(p) if p.value.is_some())));
        if !(ts_params || initialized) {
            return false;
        }
        let body = self.text(span);
        body.match_indices("super").any(|(i, _)| body[i + 5..].trim_start().starts_with('('))
    }

    fn mutate(&self, kind: &AstKind<'a>, span: Span) -> Vec<(&'static str, String)> {
        use AstKind as K;
        let mut out: Vec<(&'static str, String)> = Vec::new();
        let src = self.src;
        let text = |s: Span| &src[s.start as usize..s.end as usize];
        match kind {
            K::BinaryExpression(b) => {
                let op = b.operator;
                let arith = match op {
                    BinaryOperator::Addition => Some("-"),
                    BinaryOperator::Subtraction => Some("+"),
                    BinaryOperator::Multiplication => Some("/"),
                    BinaryOperator::Division => Some("*"),
                    BinaryOperator::Remainder => Some("*"),
                    _ => None,
                };
                if let Some(to) = arith {
                    let left_type = match &b.left {
                        Expression::BinaryExpression(l) => &l.right,
                        other => other,
                    };
                    if !Self::is_stringish(&b.right) && !Self::is_stringish(left_type) {
                        out.push(("ArithmeticOperator", self.swap_operator(span, b.left.span(), b.right.span(), op.as_str(), to)));
                    }
                }
                let equality: &[&str] = match op {
                    BinaryOperator::LessThan => &["<=", ">="],
                    BinaryOperator::LessEqualThan => &["<", ">"],
                    BinaryOperator::GreaterThan => &[">=", "<="],
                    BinaryOperator::GreaterEqualThan => &[">", "<"],
                    BinaryOperator::Equality => &["!="],
                    BinaryOperator::Inequality => &["=="],
                    BinaryOperator::StrictEquality => &["!=="],
                    BinaryOperator::StrictInequality => &["==="],
                    _ => &[],
                };
                for to in equality {
                    out.push(("EqualityOperator", self.swap_operator(span, b.left.span(), b.right.span(), op.as_str(), to)));
                }
            }
            K::LogicalExpression(l) => {
                let to = match l.operator {
                    LogicalOperator::And => "||",
                    LogicalOperator::Or => "&&",
                    LogicalOperator::Coalesce => "&&",
                };
                // `??` cannot be mixed with `&&`/`||` without parentheses (a SyntaxError), and
                // span edits do not re-print the tree the way Babel does, so a logical operand is
                // parenthesized. Found on burgee/paratext: `cwd ?? runtime.cwd ?? ''`.
                let operand = |e: &Expression<'_>| {
                    let t = text(e.span());
                    if matches!(e, Expression::LogicalExpression(_)) { format!("({t})") } else { t.to_string() }
                };
                let between = &src[l.left.span().end as usize..l.right.span().start as usize];
                let at = between.find(l.operator.as_str()).unwrap_or(0);
                out.push((
                    "LogicalOperator",
                    format!(
                        "{}{}{}{}{}{}{}",
                        &src[span.start as usize..l.left.span().start as usize],
                        operand(&l.left),
                        &between[..at],
                        to,
                        &between[at + l.operator.as_str().len()..],
                        operand(&l.right),
                        &src[l.right.span().end as usize..span.end as usize]
                    ),
                ));
            }
            K::AssignmentExpression(a) => {
                use AssignmentOperator as A;
                let to = match a.operator {
                    A::Addition => Some("-="),
                    A::Subtraction => Some("+="),
                    A::Multiplication => Some("/="),
                    A::Division => Some("*="),
                    A::Remainder => Some("*="),
                    A::ShiftLeft => Some(">>="),
                    A::ShiftRight => Some("<<="),
                    A::BitwiseAnd => Some("|="),
                    A::BitwiseOR => Some("&="),
                    A::LogicalAnd => Some("||="),
                    A::LogicalOr => Some("&&="),
                    A::LogicalNullish => Some("&&="),
                    _ => None,
                };
                let string_ok = matches!(a.operator, A::LogicalAnd | A::LogicalOr | A::LogicalNullish);
                if let Some(to) = to {
                    if !(Self::is_stringish(&a.right) && !string_ok) {
                        out.push(("AssignmentOperator", self.swap_operator(span, a.left.span(), a.right.span(), a.operator.as_str(), to)));
                    }
                }
            }
            K::UnaryExpression(u) => {
                let after = &src[(span.start as usize + u.operator.as_str().len())..span.end as usize];
                match u.operator {
                    UnaryOperator::LogicalNot => out.push(("BooleanLiteral", after.trim_start().to_string())),
                    UnaryOperator::UnaryPlus => out.push(("UnaryOperator", format!("-{after}"))),
                    UnaryOperator::UnaryNegation => out.push(("UnaryOperator", format!("+{after}"))),
                    UnaryOperator::BitwiseNot => out.push(("UnaryOperator", after.trim_start().to_string())),
                    _ => {}
                }
            }
            K::UpdateExpression(u) => {
                let to = match u.operator {
                    UpdateOperator::Increment => "--",
                    UpdateOperator::Decrement => "++",
                };
                let replacement = if u.prefix {
                    format!("{to}{}", &src[span.start as usize + 2..span.end as usize])
                } else {
                    format!("{}{to}", &src[span.start as usize..span.end as usize - 2])
                };
                out.push(("UpdateOperator", replacement));
            }
            K::BooleanLiteral(b) => out.push(("BooleanLiteral", (!b.value).to_string())),
            // Beyond Stryker's 17 families: numbers, PIT's "inline constant". 0 -> 1, 1 -> 0, anything
            // else n -> n + 1, the off-by-one a test of a limit or an index should notice. Off under
            // --stryker-compat, which keeps Stryker's mutant set exactly.
            K::NumericLiteral(n) if !self.options.stryker_compat && self.valid_numeric_parent(span) => {
                out.push(("NumericLiteral", numeric_mutant(n.value)));
            }
            K::StringLiteral(s) => {
                if self.valid_string_parent(span) {
                    out.push(("StringLiteral", if s.value.is_empty() { "\"Stryker was here!\"".into() } else { "\"\"".into() }));
                }
                // Stryker's "obvious regex string": the first argument of `new RegExp(…)` (a call
                // without `new` is not one). Flags count only when they are a string literal too.
                // No validity filter here: an invalid pattern throws only when its mutant runs.
                if let Some(K::NewExpression(n)) = self.parent() {
                    let first = n.arguments.first().is_some_and(|a| a.span() == span);
                    if first && matches!(&n.callee, Expression::Identifier(id) if id.name == "RegExp") {
                        if let Some(pattern) = s.value.as_str() {
                            let flags = match n.arguments.get(1) {
                                Some(Argument::StringLiteral(f)) => f.value.as_str(),
                                _ => None,
                            };
                            for m in regex_mutants(pattern, flags) {
                                out.push(("Regex", js_string(&m)));
                            }
                        }
                    }
                }
            }
            K::RegExpLiteral(r) => {
                let literal = text(span);
                let flags = &literal[literal.rfind('/').map_or(literal.len(), |i| i + 1)..];
                // A regex literal that does not compile is an early SyntaxError: it would fail the
                // whole file, every other mutant with it, so such mutants (`\v` -> `\V` under `u`,
                // which weapon-regex prints) are dropped. The re-parse net cannot see this, as oxc
                // does not validate patterns while parsing.
                for m in regex_mutants(r.regex.pattern.text.as_str(), Some(flags)) {
                    if is_valid(&m, flags) {
                        out.push(("Regex", format!("/{m}/{flags}")));
                    }
                }
            }
            K::TemplateLiteral(t) => {
                if !matches!(self.parent(), Some(K::TaggedTemplateExpression(_))) {
                    let empty = t.quasis.len() == 1 && t.quasis[0].value.raw.is_empty();
                    out.push(("StringLiteral", if empty { "`Stryker was here!`".into() } else { "``".into() }));
                }
            }
            K::ArrayExpression(a) => out.push(("ArrayDeclaration", if a.elements.is_empty() { "[\"Stryker was here\"]".into() } else { "[]".into() })),
            K::NewExpression(n) => {
                if matches!(&n.callee, Expression::Identifier(id) if id.name == "Array") {
                    out.push(("ArrayDeclaration", if n.arguments.is_empty() { "new Array([])".into() } else { "new Array()".into() }));
                }
            }
            K::ObjectExpression(o) => {
                if !o.properties.is_empty() {
                    out.push(("ObjectLiteral", "{}".into()));
                }
            }
            K::ArrowFunctionExpression(a) => {
                if let Some(body) = a.get_expression() {
                    if !matches!(body, Expression::Identifier(id) if id.name == "undefined") {
                        out.push(("ArrowFunction", "() => undefined".into()));
                    }
                }
            }
            K::BlockStatement(b) => {
                if !b.body.is_empty() {
                    out.push(("BlockStatement", "{}".into()));
                }
            }
            K::FunctionBody(b) => {
                if self.is_function_block(kind) && !b.statements.is_empty() && !self.invalid_constructor_body(span) {
                    out.push(("BlockStatement", "{}".into()));
                }
            }
            K::ForStatement(f) => {
                if f.test.is_none() {
                    let from = f.init.as_ref().map_or_else(|| src[span.start as usize..].find('(').map_or(span.start as usize, |i| span.start as usize + i), |i| i.span().end as usize);
                    if let Some(semi) = src[from..].find(';').map(|i| from + i) {
                        out.push(("ConditionalExpression", format!("{} false{}", &src[span.start as usize..=semi], &src[semi + 1..span.end as usize])));
                    }
                }
            }
            K::SwitchCase(c) => {
                if !c.consequent.is_empty() {
                    // Reported as Stryker reports it: the case with its body emptied (`case 1:`).
                    // What runs is the same either way (`applied` keeps the head, skips the body).
                    let from = c.test.as_ref().map_or(span.start as usize + "default".len(), |t| t.span().end as usize);
                    let head = src[from..].find(':').map_or(&src[span.start as usize..span.end as usize], |i| &src[span.start as usize..=from + i]);
                    out.push(("ConditionalExpression", head.to_string()));
                }
            }
            K::ExpressionStatement(s) => {
                if let Expression::CallExpression(c) = &s.expression {
                    if !matches!(&c.callee, Expression::Super(_)) {
                        out.push(("CallExpression", ";".into()));
                    }
                }
            }
            K::ThrowStatement(t) => {
                if matches!(&t.argument, Expression::NewExpression(_)) {
                    out.push(("CallExpression", ";".into()));
                }
            }
            K::CallExpression(c) => {
                if matches!(&c.callee, Expression::Identifier(id) if id.name == "Array") {
                    out.push(("ArrayDeclaration", if c.arguments.is_empty() { "Array([])".into() } else { "Array()".into() }));
                }
                if let Expression::StaticMemberExpression(m) = &c.callee {
                    if let Some(to) = method_replacement(m.property.name.as_str()) {
                        let property = m.property.span;
                        match to {
                            None => {
                                let between = &src[m.object.span().end as usize..property.start as usize];
                                let trimmed = between.trim_end().trim_end_matches(['.', '?']).trim_end_matches('?');
                                out.push(("MethodExpression", format!("{}{}", &src[m.span.start as usize..m.object.span().end as usize], trimmed)));
                            }
                            Some(to) => out.push(("MethodExpression", format!("{}{}{}", &src[span.start as usize..property.start as usize], to, &src[property.end as usize..span.end as usize]))),
                        }
                    }
                }
                // The replacement covers the node's span, which starts at a parenthesized callee's
                // `(` (oxc drops the parens, not their extent): built from the callee's own span it
                // lost the `(` and kept the `)` (linegauge check.ts, `(p as T | null)?.w`, 2026-10-27).
                if c.optional {
                    let callee = c.callee.span();
                    out.push(("OptionalChaining", format!("{}{}", &src[span.start as usize..callee.end as usize], src[callee.end as usize..span.end as usize].replacen("?.", "", 1))));
                }
            }
            K::StaticMemberExpression(m) if m.optional => {
                let object = m.object.span();
                let between = &src[object.end as usize..m.property.span.start as usize];
                out.push(("OptionalChaining", format!("{}{}{}", &src[span.start as usize..object.end as usize], between.replacen("?.", ".", 1), &src[m.property.span.start as usize..span.end as usize])));
            }
            K::ComputedMemberExpression(m) if m.optional => {
                let object = m.object.span();
                let between = &src[object.end as usize..m.expression.span().start as usize];
                out.push(("OptionalChaining", format!("{}{}{}", &src[span.start as usize..object.end as usize], between.replacen("?.", "", 1), &src[m.expression.span().start as usize..span.end as usize])));
            }
            _ => {}
        }
        // ConditionalExpression on tests and boolean expressions (needs the parent).
        if self.is_expression(kind) {
            let parent = self.parent();
            let test_of_loop = match parent {
                Some(K::ForStatement(f)) => f.test.as_ref().is_some_and(|t| t.span() == span),
                Some(K::WhileStatement(w)) => w.test.span() == span,
                Some(K::DoWhileStatement(w)) => w.test.span() == span,
                _ => false,
            };
            let test_of_if = matches!(parent, Some(K::IfStatement(i)) if i.test.span() == span);
            let boolean = match kind {
                K::BinaryExpression(b) => matches!(
                    b.operator,
                    BinaryOperator::Inequality | BinaryOperator::StrictInequality | BinaryOperator::LessThan
                        | BinaryOperator::LessEqualThan | BinaryOperator::Equality | BinaryOperator::StrictEquality
                        | BinaryOperator::GreaterThan | BinaryOperator::GreaterEqualThan
                ),
                K::LogicalExpression(l) => matches!(l.operator, LogicalOperator::And | LogicalOperator::Or),
                _ => false,
            };
            if test_of_loop {
                out.push(("ConditionalExpression", "false".into()));
            } else if test_of_if {
                out.push(("ConditionalExpression", "true".into()));
                out.push(("ConditionalExpression", "false".into()));
            } else if boolean {
                match parent {
                    Some(K::LogicalExpression(p)) if p.operator == LogicalOperator::Or => out.push(("ConditionalExpression", "false".into())),
                    Some(K::LogicalExpression(p)) if p.operator == LogicalOperator::And => out.push(("ConditionalExpression", "true".into())),
                    _ => {
                        out.push(("ConditionalExpression", "true".into()));
                        out.push(("ConditionalExpression", "false".into()));
                    }
                }
            }
        }
        out
    }
}

fn method_replacement(name: &str) -> Option<Option<&'static str>> {
    let pairs: &[(&str, Option<&'static str>)] = &[
        ("charAt", None), ("endsWith", Some("startsWith")), ("startsWith", Some("endsWith")),
        ("every", Some("some")), ("some", Some("every")), ("filter", None), ("reverse", None),
        ("slice", None), ("sort", None), ("substr", None), ("substring", None),
        ("toLocaleLowerCase", Some("toLocaleUpperCase")), ("toLocaleUpperCase", Some("toLocaleLowerCase")),
        ("toLowerCase", Some("toUpperCase")), ("toUpperCase", Some("toLowerCase")), ("trim", None),
        ("trimEnd", Some("trimStart")), ("trimStart", Some("trimEnd")), ("min", Some("max")), ("max", Some("min")),
        ("setDate", Some("setTime")), ("setTime", Some("setDate")), ("setFullYear", Some("setMonth")),
        ("setMonth", Some("setFullYear")), ("setHours", Some("setMinutes")), ("setMinutes", Some("setHours")),
        ("setSeconds", Some("setMilliseconds")), ("setMilliseconds", Some("setSeconds")),
        ("setUTCDate", Some("setTime")), ("setUTCFullYear", Some("setUTCMonth")), ("setUTCMonth", Some("setUTCFullYear")),
        ("setUTCHours", Some("setUTCMinutes")), ("setUTCMinutes", Some("setUTCHours")),
        ("setUTCSeconds", Some("setUTCMilliseconds")), ("setUTCMilliseconds", Some("setUTCSeconds")),
    ];
    pairs.iter().find(|(k, _)| *k == name).map(|(_, v)| *v)
}

impl<'a> Visit<'a> for Collector<'a> {
    fn enter_node(&mut self, kind: AstKind<'a>) {
        let id = self.next_id;
        self.next_id += 1;
        if self.skip_depth > 0 || is_type_node(&kind, self.options) {
            self.skip_depth += 1;
            self.stack.push(Frame { kind, id, placement: None, mutants_before: self.mutants.len(), skipped: true });
            return;
        }
        if self.ignored.is_none() {
            if let Some(reason) = self.ignore_reason(&kind) {
                self.ignored = Some((id, reason));
            }
        }
        let span = kind.span();
        if matches!(kind, AstKind::ExpressionStatement(_)) {
            self.statement_starts.insert(span.start);
        }
        let placer = if self.stack.is_empty() { None } else { self.placer_for(&kind, span) };
        let placement = placer.map(|placer| {
            let case_colon = match &kind {
                AstKind::SwitchCase(c) => {
                    let from = c.test.as_ref().map_or(span.start as usize + "default".len(), |t| t.span().end as usize);
                    self.src[from..].find(':').map(|i| (from + i + 1) as u32)
                }
                _ => None,
            };
            self.placements.push(Placement {
                placer,
                span,
                depth: self.stack.len(),
                block: matches!(kind, AstKind::BlockStatement(_)) || self.is_function_block(&kind),
                name_for: if placer == Placer::Expression { self.name_for(&kind) } else { None },
                case_colon,
                mutants: Vec::new(),
                keys: Vec::new(),
                tracked: Vec::new(),
            });
            self.placements.len() - 1
        });
        if placement.is_some() && !self.in_function() {
            if let Some(keys) = trackable_keys(&kind) {
                self.placements.push(Placement { placer: Placer::Track, span, depth: self.stack.len() + 1, block: false, name_for: None, case_colon: None, mutants: Vec::new(), tracked: vec![Vec::new(); keys.len()], keys });
            }
        }
        let mutants_before = self.mutants.len();
        if !self.stack.is_empty() {
            let host = placement.or_else(|| self.stack.iter().rev().find_map(|f| f.placement));
            if let Some(host) = host {
                let ignored = self.ignored.as_ref().map(|(_, reason)| reason.clone());
                for (mutator_name, replacement) in self.mutate(&kind, span) {
                    self.mutants.push(Raw { mutator_name, replacement, node: span, host, owner: id, dropped: false, ignored: ignored.clone() });
                }
            }
        }
        self.stack.push(Frame { kind, id, placement, mutants_before, skipped: false });
    }

    fn leave_node(&mut self, _kind: AstKind<'a>) {
        let Some(frame) = self.stack.pop() else { return };
        if frame.skipped {
            self.skip_depth -= 1;
            return;
        }
        // Stryker's CallExpression filter: keep it only when it is the subtree's sole mutant.
        // Ignored mutants neither count nor are filtered (Stryker's `mutantsInScope` leaves them
        // out), so an ignored `;` stays reported as ignored.
        let live = self.mutants[frame.mutants_before..].iter().filter(|m| !m.dropped && m.ignored.is_none()).count();
        if live != 1 {
            for m in &mut self.mutants[frame.mutants_before..] {
                if m.owner == frame.id && m.mutator_name == "CallExpression" && m.ignored.is_none() {
                    m.dropped = true;
                }
            }
        }
        if self.ignored.as_ref().is_some_and(|(id, _)| *id == frame.id) {
            self.ignored = None;
        }
    }
}

/// The keys of an object or array literal whose every key is known without running it, with the
/// span of each value; `None` for anything else (a computed key, a spread, a hole, an accessor).
fn trackable_keys(kind: &AstKind<'_>) -> Option<Vec<(String, Span)>> {
    use oxc_ast::ast::{ArrayExpressionElement, ObjectPropertyKind};
    match kind {
        AstKind::ObjectExpression(o) => o
            .properties
            .iter()
            .map(|p| match p {
                ObjectPropertyKind::ObjectProperty(p) if !p.computed && p.kind == PropertyKind::Init => {
                    let key = match &p.key {
                        PropertyKey::StaticIdentifier(id) => id.name.to_string(),
                        PropertyKey::StringLiteral(s) => s.value.as_str()?.to_string(),
                        PropertyKey::NumericLiteral(n) if n.value.fract() == 0.0 && n.value >= 0.0 && n.value < 9.0e15 => format!("{}", n.value as i64),
                        _ => return None,
                    };
                    Some((key, p.value.span()))
                }
                _ => None,
            })
            .collect(),
        AstKind::ArrayExpression(a) => a
            .elements
            .iter()
            .enumerate()
            .map(|(i, e)| match e {
                ArrayExpressionElement::SpreadElement(_) | ArrayExpressionElement::Elision(_) => None,
                e => Some((i.to_string(), e.span())),
            })
            .collect(),
        _ => None,
    }
}

// ── Positions ───────────────────────────────────────────────────────────────────────────────────

struct Lines<'a> {
    src: &'a str,
    starts: Vec<usize>,
}

impl<'a> Lines<'a> {
    fn new(src: &'a str) -> Self {
        let mut starts = vec![0];
        starts.extend(src.match_indices('\n').map(|(i, _)| i + 1));
        Self { src, starts }
    }
    fn position(&self, offset: u32) -> Position {
        let offset = offset as usize;
        let line = self.starts.partition_point(|&s| s <= offset) - 1;
        let column = self.src[self.starts[line]..offset].encode_utf16().count() + 1;
        Position { line: line as u32 + 1, column: column as u32 }
    }
}

// ── Emission ────────────────────────────────────────────────────────────────────────────────────

struct Emitter<'a> {
    src: &'a str,
    placements: Vec<Placement>,
    mutants: Vec<(Raw, String)>, // with final ids
    /// A switch that opens an expression statement opens its line with `(`. Without semicolons
    /// that line is read as a call on the line before (`const u = m ?? {}` then `tokens += u.a`
    /// became `const u = (..)(..)`, a TDZ error: subagent-gateway model-mix-core.mjs, 2026-12-01).
    statement_starts: std::collections::HashSet<u32>,
}

impl Emitter<'_> {
    fn applied(&self, m: &Raw) -> String {
        let host = self.placements[m.host].span;
        if m.mutator_name == "ConditionalExpression" && self.placements[m.host].placer == Placer::SwitchCase {
            return String::new();
        }
        format!("{}{}{}", &self.src[host.start as usize..m.node.start as usize], m.replacement, &self.src[m.node.end as usize..host.end as usize])
    }

    /// Render `[start, end)` with every placement inside it (in `order`, from index `*cursor`).
    fn render(&self, start: u32, end: u32, order: &[usize], cursor: &mut usize) -> String {
        let mut out = String::new();
        let mut at = start;
        while *cursor < order.len() {
            let p = &self.placements[order[*cursor]];
            if p.span.start >= end || p.span.end > end {
                break;
            }
            *cursor += 1;
            out.push_str(&self.src[at as usize..p.span.start as usize]);
            // A case's head (`case <test>:`) and body render separately: the test can hold mutants
            // of its own, so the rendered head is longer than the source head and the body cannot
            // be found by a source offset (controlroom tabs.ts, `case 'tab.next':`, 2026-10-27).
            let (head, inner) = match (p.placer, p.case_colon) {
                (Placer::SwitchCase, Some(colon)) => (self.render(p.span.start, colon, order, cursor), self.render(colon, p.span.end, order, cursor)),
                _ => (String::new(), self.render(p.span.start, p.span.end, order, cursor)),
            };
            out.push_str(&self.wrap(p, head, inner));
            at = p.span.end;
        }
        out.push_str(&self.src[at as usize..end as usize]);
        out
    }

    /// `head` is the rendered `case <test>:` of a SwitchCase placement (empty otherwise), and
    /// `inner` the rest of the placement's rendered text.
    fn wrap(&self, p: &Placement, head: String, inner: String) -> String {
        if p.placer == Placer::Track {
            if p.tracked.iter().all(Vec::is_empty) {
                return inner;
            }
            let keys = p.keys.iter().zip(&p.tracked).filter(|(_, ids)| !ids.is_empty()).map(|((k, _), ids)| format!("{}: [{}]", js_string(k), ids.iter().map(|id| format!("\"{id}\"")).collect::<Vec<_>>().join(", "))).collect::<Vec<_>>().join(", ");
            return format!("oxmTrack({inner}, {{ {keys} }})");
        }
        let live: Vec<&(Raw, String)> = p.mutants.iter().map(|&i| &self.mutants[i]).filter(|(m, _)| !m.dropped).collect();
        if live.is_empty() {
            return head + &inner;
        }
        let ids = live.iter().map(|(_, id)| format!("\"{id}\"")).collect::<Vec<_>>().join(", ");
        match p.placer {
            Placer::Expression => {
                let original = match &p.name_for {
                    Some(name) => format!("(() => {{ const {name} = {inner}; return {name}; }})()"),
                    None => inner,
                };
                let mut expr = format!("(oxmCov({ids}), {original})");
                for (m, id) in &live {
                    expr = format!("(oxmAct(\"{id}\") ? ({}) : {expr})", guard_paren_regex(self.applied(m)));
                }
                // `void` cannot continue the line before, so ASI ends it; the comma binds loosest, so
                // the statement's value is unchanged, also when an outer switch nests this one.
                if self.statement_starts.contains(&p.span.start) { format!("void 0, {expr}") } else { expr }
            }
            Placer::Track => head + &inner, // handled above
            Placer::SwitchCase => {
                let mut stmt = format!("{{ oxmCov({ids});{inner} }}");
                for (_, id) in &live {
                    stmt = format!("if (oxmAct(\"{id}\")) {{}} else {stmt}");
                }
                format!("{head} {stmt}")
            }
            Placer::Statement => {
                let body = if p.block { &inner[1..inner.len() - 1] } else { inner.as_str() };
                let mut stmt = format!("{{ oxmCov({ids});{body} }}");
                for (m, id) in &live {
                    stmt = format!("if (oxmAct(\"{id}\")) {{ {} }} else {stmt}", self.applied(m));
                }
                if p.block { format!("{{ {stmt} }}") } else { stmt }
            }
        }
    }
}

/// The text a mutant switch puts right after an opening parenthesis. A regex literal whose body
/// opens with `<!--` cannot follow `(` for the oxc in Vite 8's transform (rolldown 1.2.14): it
/// reports "HTML comments are not allowed in modules", fails the file's transform, and every test
/// importing it fails to load (`/<!--\s*x\s*-->/u`'s Regex mutants, 2026-11-24). oxc 0.155 here
/// accepts it, so the reparse net cannot catch it. `0, ` puts a token between the two and leaves
/// the value as it was.
fn guard_paren_regex(text: String) -> String {
    if text.trim_start().starts_with("/<!--") { format!("0, {text}") } else { text }
}

/// Instrument one file. `path` is the id namespace (use the repository-relative path).
/// The replacement a number literal gets: 0 -> 1, 1 -> 0, otherwise one more, written as JavaScript.
fn numeric_mutant(value: f64) -> String {
    let next = if value == 0.0 {
        1.0
    } else if value == 1.0 {
        0.0
    } else {
        value + 1.0
    };
    if next.fract() == 0.0 && next.abs() < 9.0e15 {
        format!("{}", next as i64)
    } else {
        format!("{next}")
    }
}

pub fn instrument(path: &str, source: &str, options: &Options) -> Result<Instrumented, String> {
    let allocator = Allocator::default();
    let source_type = SourceType::from_path(path).unwrap_or_default();
    let parsed = Parser::new(&allocator, source, source_type)
        .with_options(ParseOptions { preserve_parens: false, ..ParseOptions::default() })
        .parse();
    if let Some(e) = parsed.diagnostics.errors().next() {
        return Err(format!("{path}: {e}"));
    }
    let mut c = Collector { src: source, options, stack: Vec::new(), skip_depth: 0, ignored: None, placements: Vec::new(), mutants: Vec::new(), next_id: 0, statement_starts: std::collections::HashSet::new() };
    c.visit_program(&parsed.program);

    let lines = Lines::new(source);
    let mut seen = std::collections::HashSet::new();
    let mut mutants = Vec::new();
    let mut with_ids = Vec::with_capacity(c.mutants.len());
    let mut placed = 0usize;
    for (i, m) in c.mutants.into_iter().enumerate() {
        let start = lines.position(m.node.start);
        let end = lines.position(m.node.end);
        let mut id = stable_id(path, (start.line, start.column), (end.line, end.column), m.mutator_name, &m.replacement);
        // Two mutants with the same span, mutator and replacement would share a switch. None is
        // known to exist; if one ever does, it gets a suffix rather than silently merging.
        let mut n = 1;
        while !m.dropped && !seen.insert(id.clone()) {
            n += 1;
            id = format!("{}-{n}", &id[..16]);
        }
        if !m.dropped {
            // The innermost tracked literal with a property whose value holds this mutant.
            let tracker = if m.ignored.is_none() {
                c.placements
                    .iter()
                    .enumerate()
                    .filter(|(_, p)| p.placer == Placer::Track)
                    .filter_map(|(pi, p)| p.keys.iter().position(|(_, v)| v.start <= m.node.start && m.node.end <= v.end).map(|ki| (pi, ki, p.span.end - p.span.start)))
                    .min_by_key(|&(_, _, len)| len)
            } else {
                None
            };
            if let Some((pi, ki, _)) = tracker {
                c.placements[pi].tracked[ki].push(id.clone());
            }
            mutants.push(Mutant { id: id.clone(), mutator_name: m.mutator_name, replacement: m.replacement.clone(), start, end, ignored: m.ignored.clone(), tracked: tracker.is_some() });
            // An ignored mutant is reported, never placed: its subtree keeps its source text.
            if m.ignored.is_none() {
                c.placements[m.host].mutants.push(i);
                placed += 1;
            }
        }
        with_ids.push((m, id));
    }
    if placed == 0 {
        return Ok(Instrumented { code: None, mutants });
    }
    // Placements in document order, outer before inner on equal spans.
    let mut order: Vec<usize> = (0..c.placements.len()).collect();
    order.sort_by(|&a, &b| {
        let (pa, pb) = (&c.placements[a], &c.placements[b]);
        pa.span.start.cmp(&pb.span.start).then(pb.span.end.cmp(&pa.span.end)).then(pa.depth.cmp(&pb.depth))
    });
    let emitter = Emitter { src: source, placements: c.placements, mutants: with_ids, statement_starts: c.statement_starts };
    let mut cursor = 0;
    let body = emitter.render(0, source.len() as u32, &order, &mut cursor);
    // A hashbang must stay the first line (bellpull cli.ts and every other package's cli.ts,
    // 2026-10-27); it holds no mutants, so the header goes right after it.
    let code = match &parsed.program.hashbang {
        Some(h) => {
            let end = h.span.end as usize;
            format!("{}\n{}{}", &body[..end], header(NAMESPACE), &body[end..])
        }
        None => header(NAMESPACE) + &body,
    };
    // The safety net: instrumented code that does not parse is never served. Span edits cannot
    // re-print the tree, so an emitter bug would otherwise surface as a test file that collects
    // nothing, which a dry run reads as "no tests" (burgee/paratext, 2026-10-26).
    let check = Allocator::default();
    // Reparsed as the kind the source resolved to (a `.ts` path is Unambiguous until the parse sees
    // `import`/`export`): Unambiguous lexes `-->` inside a template as an HTML comment, then rejects
    // it once the file turns out to be a module (burgee triggerlist brief.ts, 2026-11-24).
    let resolved = parsed.program.source_type;
    let reparsed = Parser::new(&check, &code, resolved).with_options(ParseOptions { preserve_parens: false, ..ParseOptions::default() }).parse();
    if let Some(e) = reparsed.diagnostics.errors().next() {
        let at = e.labels.as_ref().first().map_or(0, |l| l.offset() as usize);
        let from = code.floor_char_boundary(at.saturating_sub(80));
        let to = code.ceil_char_boundary((at + 80).min(code.len()));
        return Err(format!("{path}: oxmutate emitted code that does not parse ({e}) near: {}. This is an oxmutate bug; please report it with this file.", &code[from..to]));
    }
    Ok(Instrumented { code: Some(code), mutants })
}

#[allow(dead_code)]
fn _unused(_: &Argument<'_>, _: &PropertyKey<'_>, _: &ChainElement<'_>) {}
