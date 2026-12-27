# SonarQube's Java rules: which part of the kit answers each one

A SonarQube quality gate can fail a pull request on any rule its profile turns on. This page sorts every rule once, so an adopting project does not learn them one failed gate at a time.

Source: the rule metadata of https://github.com/SonarSource/sonar-java at commit `9dc3164` (2026-12-21), read 2026-12-27. It holds 765 active rules; 14 deprecated ones are left out. The descriptions are this kit's own short wording. For the full text, look the number up in SonarQube, or open `sonar-java-plugin/src/main/resources/org/sonar/l10n/java/rules/java/S<number>.html` in that repository.

## Result

| Answered by | Rules | What it means |
| --- | --- | --- |
| A tool in the preset | 128 | `npm run check` reports at least one form of the problem before Sonar does: Error Prone 102, the formatter 14, Checkstyle 11, the compiler 1 |
| The Java page | 118 | The rule shapes the design or the test, so a late fix often means a rewrite. [The page](../../kit/pages/java.md) states the principle behind it. 11 of these also have a tool |
| Sonar only | 530 | Mostly local fixes, or rules for one framework. Run the analysis and fix what it reports |

## How to read it

- **A tool match is partial.** Each Error Prone match was checked by running the pinned 2.53.0, with its default checks, on a small sample that breaks the rule. The formatter and Checkstyle were run on samples too. One caught form does not mean every form is caught.
- **Limits differ.** The preset's limits for complexity, method length and parameters are its own, not Sonar's. Checkstyle reads production code only.
- **"Sonar only" can hide a tool match.** Where a sample was not caught, or none was written, the rule is listed as Sonar only. Samples were not written for every rule.
- **A page match is guidance, not enforcement.** The page covers the principle, so an agent can still break the rule.
- **Not every rule applies.** The project's quality profile decides which rules are on, and some contradict each other (S1105 and S1106, S1107 and S1108). The metadata read here does not say which rules the default profile holds.
- **Where** is the code the rule reads: production (Main), tests, or both.

**(synthesis)** 530 rules cannot be taught in a page with a small context budget, and most need no teaching: the fix is a few lines. What stops the cycle of failing, fixing and failing again is to run the same Sonar analysis before the pull request. The page is worth its space only for the rules that change how code is first written.

When a rule keeps failing in practice, move it: to a tool if one can catch it, or to the page if it needs a principle.

## Every rule

| Rule | What it flags | Type | Where | Answered by |
| --- | --- | --- | --- | --- |
| S100 | method naming | Smell | Main | Checkstyle `MethodName` |
| S101 | class naming | Smell | Main | Checkstyle `TypeName` |
| S103 | line length | Smell | Main | Formatter |
| S104 | file length | Smell | Main | Sonar only |
| S105 | tab characters | Smell | Main | Formatter |
| S106 | printing to standard output instead of logging | Smell | Main | Sonar only |
| S107 | too many parameters | Smell | Main | Checkstyle `ParameterNumber` |
| S108 | empty block | Smell | Both | Error Prone `EmptyCatch` |
| S109 | magic numbers | Smell | Main | Sonar only |
| S110 | deep inheritance | Smell | Main | Page: Design |
| S112 | throwing generic exceptions | Smell | Main | Page: Errors |
| S113 | missing newline at end of file | Smell | Main | Formatter |
| S114 | interface naming | Smell | Both | Checkstyle `TypeName` |
| S115 | constant naming | Smell | Both | Checkstyle `ConstantName` |
| S116 | field naming | Smell | Both | Checkstyle `MemberName` |
| S117 | local variable and parameter naming | Smell | Both | Checkstyle `LocalVariableName` |
| S118 | abstract class naming | Smell | Main | Sonar only |
| S119 | type parameter naming | Smell | Both | Sonar only |
| S120 | package naming | Smell | Main | Checkstyle `PackageName` |
| S121 | missing braces | Smell | Main | Sonar only |
| S122 | several statements on one line | Smell | Main | Formatter |
| S124 | comments matching a configured pattern | Smell | Main | Sonar only |
| S125 | commented-out code | Smell | Both | Sonar only |
| S126 | `else if` chain without a final `else` | Smell | Main | Sonar only |
| S127 | loop bound that changes inside the loop | Smell | Main | Sonar only |
| S128 | switch case falling through | Smell | Both | Error Prone `FallThrough` |
| S131 | switch without `default` | Smell | Both | Sonar only |
| S134 | deeply nested control flow | Smell | Main | Page: Design |
| S135 | several `break` or `continue` in one loop | Smell | Main | Sonar only |
| S138 | long method | Smell | Main | Checkstyle `MethodLength` + Page: Design |
| S139 | trailing comments | Smell | Main | Sonar only |
| S818 | lower-case literal suffix | Smell | Main | Sonar only |
| S864 | mixed operators without parentheses | Smell | Main | Error Prone `OperatorPrecedence` |
| S881 | `++` or `--` inside a larger expression | Smell | Main | Sonar only |
| S888 | `==` or `!=` as a loop's end condition | Smell | Main | Sonar only |
| S899 | ignored status result, such as `File.delete()` | Bug | Main | Sonar only |
| S909 | any use of `continue` | Smell | Main | Sonar only |
| S923 | variable-length parameters | Smell | Main | Sonar only |
| S1065 | unused label | Smell | Main | Error Prone `UnusedLabel` |
| S1066 | nested `if`s that could be one | Smell | Both | Sonar only |
| S1067 | condition with too many operators | Smell | Main | Sonar only |
| S1068 | unused private field | Smell | Both | Error Prone `UnusedVariable` |
| S1075 | hard-coded URI or path | Smell | Main | Page: Design |
| S1104 | public mutable field | Smell | Main | Page: Design |
| S1105 | opening brace at end of line | Smell | Main | Formatter |
| S1106 | opening brace on its own line (contradicts S1105) | Smell | Main | Sonar only |
| S1107 | `else`/`catch` on the closing brace's line | Smell | Main | Formatter |
| S1108 | `else`/`catch` on a new line (contradicts S1107) | Smell | Main | Sonar only |
| S1109 | closing brace at start of line | Smell | Main | Formatter |
| S1110 | redundant parentheses | Smell | Both | Error Prone `UnnecessaryParentheses` |
| S1111 | calling `finalize()` | Bug | Main | Sonar only |
| S1113 | overriding `finalize()` | Smell | Main | Error Prone `Finalize` |
| S1116 | empty statement | Smell | Both | Formatter |
| S1117 | local variable hiding a field | Smell | Both | Sonar only |
| S1118 | utility class with a public constructor | Smell | Main | Sonar only |
| S1119 | any use of labels | Smell | Main | Sonar only |
| S1120 | inconsistent indentation | Smell | Main | Formatter |
| S1121 | assignment inside an expression | Smell | Main | Error Prone `AssignmentExpression` |
| S1123 | deprecation without both annotation and Javadoc tag | Smell | Main | Sonar only |
| S1124 | modifier order | Smell | Both | Formatter |
| S1125 | comparison with a boolean literal | Smell | Main | Sonar only |
| S1126 | `if` that only returns true or false | Smell | Main | Sonar only |
| S1128 | unused import | Smell | Both | Formatter |
| S1130 | superfluous `throws` entry | Smell | Both | Sonar only |
| S1132 | string literal on the right of `equals` | Smell | Main | Sonar only |
| S1133 | deprecated code still present | Smell | Main | Sonar only |
| S1134 | FIXME comments | Smell | Both | Sonar only |
| S1135 | TODO comments | Smell | Both | Sonar only |
| S1141 | nested `try` blocks | Smell | Main | Page: Design |
| S1142 | too many `return`s | Smell | Main | Sonar only |
| S1143 | jump out of a `finally` block | Bug | Main | Error Prone `Finally` |
| S1144 | unused private method | Smell | Both | Error Prone `UnusedMethod` |
| S1147 | calling `System.exit` | Smell | Main | Sonar only |
| S1149 | legacy synchronized classes (`Vector`, `StringBuffer`) | Smell | Main | Error Prone `JdkObsolete` |
| S1150 | implementing `Enumeration` | Smell | Main | Sonar only |
| S1151 | long switch case | Smell | Main | Page: Design |
| S1153 | needless `String.valueOf` in a concatenation | Smell | Main | Sonar only |
| S1155 | size compared with zero instead of `isEmpty()` | Smell | Main | Sonar only |
| S1157 | changing case to compare strings | Smell | Main | Sonar only |
| S1158 | boxing only to convert or compare | Smell | Main | Sonar only |
| S1160 | several checked exceptions on a public method | Smell | Main | Page: Errors |
| S1161 | missing `@Override` | Smell | Both | Error Prone `MissingOverride` |
| S1162 | throwing checked exceptions | Smell | Main | Page: Errors |
| S1163 | throwing from a `finally` block | Smell | Main | Error Prone `Finally` |
| S1165 | mutable field in an exception class | Smell | Main | Page: Design |
| S1166 | original exception lost in a handler | Smell | Main | Page: Errors |
| S1168 | null returned for an empty array or collection | Smell | Main | Sonar only |
| S1170 | constant field that is not static | Smell | Main | Sonar only |
| S1171 | instance initializer block | Smell | Main | Sonar only |
| S1172 | unused parameter | Smell | Both | Error Prone `UnusedVariable` |
| S1174 | public `finalize()` | Smell | Main | Sonar only |
| S1175 | `finalize()` with the wrong signature | Bug | Main | Sonar only |
| S1176 | public API without Javadoc | Smell | Main | Checkstyle `MissingJavadocType` |
| S1181 | catching `Throwable` or `Error` | Smell | Main | Page: Errors |
| S1182 | `clone` without `Cloneable` and `super.clone()` | Smell | Main | Sonar only |
| S1185 | override that only calls super | Smell | Main | Sonar only |
| S1186 | empty method without a reason | Smell | Both | Sonar only |
| S1188 | long anonymous class | Smell | Main | Page: Design |
| S1190 | name that is or may become a keyword | Smell | Main | Sonar only |
| S1191 | use of `sun.*` classes | Smell | Main | Sonar only |
| S1192 | repeated string literal | Smell | Main | Sonar only |
| S1193 | `instanceof` on a caught exception | Smell | Main | Sonar only |
| S1194 | extending `Error` | Smell | Main | Sonar only |
| S1195 | array brackets after the method signature | Smell | Main | Sonar only |
| S1197 | array brackets on the variable | Smell | Both | Sonar only |
| S1199 | bare nested block | Smell | Main | Sonar only |
| S1200 | class coupled to too many others | Smell | Main | Page: Design |
| S1201 | `equals` that does not take `Object` | Bug | Main | Error Prone `NonOverridingEquals` |
| S1206 | `equals` without `hashCode`, or the reverse | Bug | Main | Error Prone `EqualsHashCode` |
| S1210 | `compareTo` without `equals` | Smell | Main | Sonar only |
| S1213 | member order in a class | Smell | Main | Sonar only |
| S1214 | interface holding only constants | Smell | Main | Sonar only |
| S1215 | explicit garbage collection | Smell | Main | Sonar only |
| S1217 | calling `Thread.run()` directly | Bug | Main | Error Prone `DoNotCall` |
| S1219 | stray label in a switch | Smell | Main | Sonar only |
| S1220 | unnamed package | Smell | Both | Sonar only |
| S1221 | near-miss names such as `hashcode` | Bug | Main | Sonar only |
| S1223 | method named like its class | Smell | Both | Sonar only |
| S1226 | parameter overwritten before it is read | Bug | Main | Sonar only |
| S1228 | package without `package-info.java` | Smell | Main | Sonar only |
| S1244 | floating-point equality | Bug | Main | Sonar only |
| S1258 | private fields but no constructor | Smell | Main | Sonar only |
| S1264 | `for` that should be a `while` | Smell | Main | Sonar only |
| S1301 | switch with fewer than three cases | Smell | Main | Sonar only |
| S1309 | any `@SuppressWarnings` | Smell | Main | Sonar only |
| S1310 | PMD suppression comments | Smell | Main | Sonar only |
| S1312 | logger modifiers and naming | Smell | Main | Sonar only |
| S1313 | hard-coded IP address | Smell | Main | Page: Design |
| S1314 | octal literal | Smell | Main | Sonar only |
| S1315 | Checkstyle suppression comments | Smell | Main | Sonar only |
| S1317 | string builder created from a `char` | Bug | Main | Error Prone `StringBuilderInitWithChar` |
| S1319 | concrete collection type in a declaration | Smell | Main | Error Prone `NonApiType` |
| S1444 | public static field that is not constant | Smell | Main | Page: Design |
| S1448 | class with too many methods | Smell | Main | Page: Design |
| S1449 | string operation using the default locale | Smell | Main | Error Prone `StringCaseLocaleUsage` |
| S1450 | field used only as a local variable | Smell | Main | Sonar only |
| S1451 | missing licence header | Smell | Main | Sonar only |
| S1452 | wildcard in a return type | Smell | Main | Sonar only |
| S1479 | switch with too many cases | Smell | Main | Page: Design |
| S1481 | unused local variable | Smell | Both | Error Prone `UnusedVariable` |
| S1488 | variable returned right after its declaration | Smell | Both | Sonar only |
| S1541 | high cyclomatic complexity | Smell | Main | Checkstyle `CyclomaticComplexity` + Page: Design |
| S1596 | untyped `Collections.EMPTY_*` constants | Smell | Main | Sonar only |
| S1598 | package not matching its folder | Smell | Both | Sonar only |
| S1602 | lambda block around one statement | Smell | Main | Sonar only |
| S1604 | anonymous class that could be a lambda | Smell | Main | Sonar only |
| S1607 | disabled test without a reason | Smell | Tests | Sonar only |
| S1611 | parentheses around one lambda parameter | Smell | Both | Sonar only |
| S1612 | lambda that could be a method reference | Smell | Both | Sonar only |
| S1640 | map with enum keys that is not an `EnumMap` | Smell | Both | Sonar only |
| S1641 | set of enums that is not an `EnumSet` | Smell | Main | Sonar only |
| S1643 | string concatenation in a loop | Smell | Both | Sonar only |
| S1656 | self-assignment | Bug | Both | Error Prone `SelfAssignment` |
| S1659 | several variables in one declaration | Smell | Main | Sonar only |
| S1694 | abstract class that is all abstract or all concrete | Smell | Main | Sonar only |
| S1695 | throwing `NullPointerException` | Smell | Main | Sonar only |
| S1696 | catching `NullPointerException` | Smell | Main | Sonar only |
| S1698 | `==` on a type that defines `equals` | Smell | Main | Error Prone `ReferenceEquality` |
| S1699 | constructor calling an overridable method | Smell | Main | Sonar only |
| S1700 | field named like its class | Smell | Main | Sonar only |
| S1710 | wrapped repeatable annotations | Smell | Both | Sonar only |
| S1711 | copy of a standard functional interface | Smell | Main | Sonar only |
| S1751 | loop that runs at most once | Bug | Both | Sonar only |
| S1764 | same expression on both sides of an operator | Bug | Main | Error Prone `IdentityBinaryExpression` |
| S1774 | any ternary | Smell | Main | Sonar only |
| S1820 | class with too many fields | Smell | Main | Page: Design |
| S1821 | nested switch | Smell | Main | Page: Design |
| S1844 | `wait` on a `Condition` | Smell | Main | Page: Design |
| S1845 | names differing only by case | Smell | Main | Sonar only |
| S1849 | `hasNext()` that advances the iterator | Bug | Both | Sonar only |
| S1854 | unused assignment | Smell | Both | Error Prone `UnusedVariable` |
| S1858 | `toString()` on a string | Smell | Both | Sonar only |
| S1860 | locking on a value-based object | Bug | Main | Error Prone `LockOnBoxedPrimitive` + Page: Design |
| S1862 | repeated condition in an `if` chain | Bug | Both | Error Prone `AlreadyChecked` |
| S1871 | two branches with the same body | Smell | Both | Error Prone `DuplicateBranches` |
| S1872 | classes compared by name | Bug | Both | Sonar only |
| S1874 | use of deprecated code | Smell | Both | Sonar only |
| S1905 | redundant cast | Smell | Main | Sonar only |
| S1939 | redundant `extends` or `implements` | Smell | Main | Sonar only |
| S1940 | inverted boolean check | Smell | Both | Sonar only |
| S1941 | variable declared too early | Smell | Main | Sonar only |
| S1942 | needless fully qualified name | Smell | Main | Sonar only |
| S1943 | reliance on the default charset | Smell | Main | Error Prone `DefaultCharset` |
| S1948 | non-serializable field in a serializable class | Smell | Main | Sonar only |
| S1989 | exception leaving a servlet method | Vulnerability | Main | Sonar only |
| S1994 | `for` increment that ignores the loop's counter | Smell | Both | Error Prone `LoopConditionChecker` |
| S1996 | several top-level types in one file | Smell | Main | Sonar only |
| S2039 | field without explicit visibility | Smell | Main | Sonar only |
| S2047 | boolean getter naming | Smell | Main | Sonar only |
| S2053 | predictable password salt | Vulnerability | Main | Page: Design |
| S2055 | serializable class whose parent cannot be rebuilt | Bug | Main | Sonar only |
| S2057 | missing `serialVersionUID` | Smell | Main | Sonar only |
| S2059 | serializable inner class that is not static | Smell | Main | Sonar only |
| S2060 | `Externalizable` without a no-argument constructor | Bug | Main | Sonar only |
| S2061 | wrong signature on a serialization method | Bug | Main | Sonar only |
| S2062 | `readResolve` that subclasses cannot inherit | Smell | Main | Sonar only |
| S2063 | comparator that is not serializable | Smell | Main | Sonar only |
| S2065 | `transient` in a non-serializable class | Smell | Main | Sonar only |
| S2066 | serializable inner class of a non-serializable class | Bug | Main | Sonar only |
| S2068 | hard-coded credentials | Vulnerability | Main | Page: Design |
| S2077 | SQL built from strings | Vulnerability | Main | Page: Design |
| S2092 | cookie without `Secure` | Vulnerability | Main | Page: Design |
| S2093 | resource not in try-with-resources | Smell | Both | Error Prone `StreamResourceLeak` |
| S2094 | empty class | Smell | Main | Sonar only |
| S2096 | `main` that throws | Smell | Main | Sonar only |
| S2097 | `equals` without a type check | Bug | Main | Sonar only |
| S2109 | reflection on an annotation not kept at run time | Bug | Main | Error Prone `NonRuntimeAnnotation` |
| S2110 | out-of-range date value | Bug | Main | Error Prone `DateChecker` |
| S2111 | `BigDecimal` built from a double | Bug | Main | Error Prone `BigDecimalLiteralDouble` |
| S2112 | `equals` or `hashCode` on a `URL` | Smell | Main | Error Prone `URLEqualsHashCode` |
| S2114 | collection passed to its own method | Bug | Main | Error Prone `ModifyingCollectionWithItself` |
| S2115 | database connection without a password | Vulnerability | Main | Sonar only |
| S2116 | `toString` or `hashCode` on an array | Bug | Main | Error Prone `ArrayToString` |
| S2118 | writing a non-serializable object | Bug | Main | Sonar only |
| S2119 | new `Random` on each use | Bug | Main | Sonar only |
| S2121 | string operation with a fixed result | Bug | Main | Error Prone `SubstringOfZero` |
| S2122 | scheduled pool with zero core threads | Bug | Main | Sonar only |
| S2123 | increment whose result is lost | Bug | Main | Sonar only |
| S2127 | `longBitsToDouble` given an int | Bug | Main | Sonar only |
| S2129 | constructor used for strings, numbers or wrappers | Smell | Main | Error Prone `BoxedPrimitiveConstructor` |
| S2130 | boxing used to parse a primitive | Smell | Both | Sonar only |
| S2133 | object created only for `getClass()` | Smell | Both | Sonar only |
| S2134 | thread subclass without `run` | Bug | Main | Sonar only |
| S2139 | exception both logged and rethrown | Smell | Main | Page: Errors |
| S2140 | random double cast to an integer | Smell | Both | Error Prone `RandomCast` |
| S2141 | class without `hashCode` used as a hash key | Bug | Main | Sonar only |
| S2142 | swallowed `InterruptedException` | Bug | Main | Page: Errors |
| S2143 | legacy date classes | Smell | Main | Error Prone `JavaUtilDate` |
| S2147 | catch blocks that could be one | Smell | Both | Sonar only |
| S2148 | long number without underscores | Smell | Main | Sonar only |
| S2151 | `runFinalizersOnExit` | Bug | Main | Sonar only |
| S2153 | needless boxing or unboxing | Bug | Both | Sonar only |
| S2154 | ternary mixing wrapper types | Bug | Both | Error Prone `ConditionalExpressionNumericPromotion` |
| S2156 | `protected` member in a final class | Smell | Main | Error Prone `ProtectedMembersInFinalClass` |
| S2157 | `Cloneable` without `clone` | Smell | Main | Sonar only |
| S2159 | equality check that can never be true | Bug | Main | Error Prone `EqualsIncompatibleType` |
| S2160 | subclass adding fields without its own `equals` | Smell | Main | Sonar only |
| S2162 | asymmetric `equals` in a class hierarchy | Bug | Main | Sonar only |
| S2164 | arithmetic on floats | Bug | Main | Sonar only |
| S2166 | class named `...Exception` that is not one | Smell | Main | Sonar only |
| S2167 | `compareTo` returning `Integer.MIN_VALUE` | Bug | Main | Sonar only |
| S2168 | double-checked locking | Bug | Both | Error Prone `DoubleCheckedLocking` + Page: Design |
| S2175 | collection call with an impossible type | Bug | Main | Error Prone `CollectionIncompatibleType` |
| S2176 | class named like its parent or interface | Smell | Main | Sonar only |
| S2177 | method that nearly overrides its parent's | Bug | Main | Sonar only |
| S2178 | `&` or ` | Smell | Both | Error Prone `ShortCircuitBoolean` |
| S2183 | shift by zero or by too many bits | Bug | Both | Error Prone `BadShiftAmount` |
| S2184 | int arithmetic widened too late | Bug | Main | Error Prone `IntLongMath` |
| S2185 | pointless arithmetic | Smell | Both | Sonar only |
| S2186 | assertion inside `run()` | Smell | Tests | Sonar only |
| S2187 | test class without tests | Smell | Tests | Sonar only |
| S2188 | JUnit 3 override that skips super | Smell | Tests | Sonar only |
| S2196 | switch used for plain string tests | Smell | Main | Sonar only |
| S2197 | modulus compared with a positive value | Smell | Main | Sonar only |
| S2198 | comparison with a known result | Smell | Main | Sonar only |
| S2200 | `compareTo` compared with a specific number | Bug | Main | Error Prone `CompareToZero` |
| S2201 | ignored result of a pure function | Bug | Main | Error Prone `ReturnValueIgnored` |
| S2203 | stream that adds to a list by hand | Smell | Main | Sonar only |
| S2204 | `equals` on atomics | Bug | Main | Sonar only |
| S2206 | persistence annotations on both fields and getters | Bug | Main | Sonar only |
| S2208 | wildcard import | Smell | Main | Sonar only |
| S2209 | static member reached through an instance | Smell | Main | Sonar only |
| S2211 | lambda parameters without types | Smell | Main | Sonar only |
| S2221 | catching `Exception` when nothing throws it | Smell | Main | Page: Errors |
| S2225 | `toString` or `clone` returning null | Bug | Main | Error Prone `ToStringReturnsNull` |
| S2226 | mutable field in a servlet | Bug | Main | Page: Design |
| S2229 | transactional method called on the same class | Bug | Main | Page: Design |
| S2230 | non-public method with a proxy annotation | Bug | Main | Page: Design |
| S2232 | `ResultSet.isLast()` | Smell | Main | Sonar only |
| S2234 | arguments apparently in the wrong order | Smell | Main | Error Prone `ArgumentSelectionDefectChecker` |
| S2235 | catching `IllegalMonitorStateException` | Smell | Main | Page: Design |
| S2236 | `wait` or `notify` on a thread | Bug | Main | Page: Design |
| S2245 | weak random numbers in security code | Vulnerability | Main | Page: Design |
| S2250 | slow collection method in a hot place | Smell | Main | Sonar only |
| S2251 | loop counter moving the wrong way | Bug | Main | Sonar only |
| S2252 | loop that never runs | Bug | Main | Sonar only |
| S2253 | methods banned by configuration | Smell | Main | Sonar only |
| S2254 | session ID taken from the request | Vulnerability | Main | Sonar only |
| S2257 | home-made cryptography | Vulnerability | Main | Page: Design |
| S2260 | file that does not parse | Smell | Both | Compiler |
| S2272 | `next()` that does not signal the end | Bug | Main | Sonar only |
| S2273 | `wait` or `notify` without holding the lock | Bug | Main | Page: Design |
| S2274 | `wait` outside a loop | Smell | Main | Error Prone `WaitNotInLoop` + Page: Design |
| S2275 | format string that fails or misbehaves | Bug | Main | Error Prone `FormatString` |
| S2276 | sleeping while holding a lock | Bug | Main | Page: Design |
| S2293 | missing diamond operator | Smell | Main | Sonar only |
| S2301 | boolean parameter that selects behaviour | Smell | Main | Sonar only |
| S2308 | `deleteOnExit` | Smell | Main | Sonar only |
| S2309 | empty file | Smell | Main | Sonar only |
| S2325 | method that could be static | Smell | Main | Sonar only |
| S2326 | unused type parameter | Smell | Main | Error Prone `UnusedTypeParameter` |
| S2333 | redundant modifier | Smell | Main | Sonar only |
| S2384 | mutable field stored or returned without a copy | Smell | Main | Page: Design |
| S2386 | mutable public static field | Smell | Main | Error Prone `MutablePublicArray` + Page: Design |
| S2387 | field hiding a parent's field | Smell | Main | Error Prone `HidingField` |
| S2388 | ambiguous call between parent and outer class | Smell | Main | Sonar only |
| S2390 | class initialization that uses a subclass | Bug | Main | Error Prone `ClassInitializationDeadlock` |
| S2437 | bit operation with no effect | Smell | Main | Sonar only |
| S2438 | thread passed as a runnable | Smell | Main | Page: Design |
| S2440 | instance of an all-static class | Smell | Main | Sonar only |
| S2441 | non-serializable object in an HTTP session | Bug | Main | Sonar only |
| S2442 | `synchronized` on a concurrency object | Smell | Main | Page: Design |
| S2444 | unsafe lazy static initialization | Smell | Main | Page: Design |
| S2445 | lock on a field that can change | Bug | Main | Error Prone `SynchronizeOnNonFinalField` + Page: Design |
| S2446 | `notify` instead of `notifyAll` | Bug | Main | Page: Design |
| S2447 | null returned as a `Boolean` | Smell | Main | Sonar only |
| S2479 | invisible characters in a literal | Smell | Main | Sonar only |
| S2612 | world-accessible file permissions | Vulnerability | Main | Sonar only |
| S2629 | costly work in a logging or precondition argument | Smell | Main | Sonar only |
| S2638 | override that changes its parent's contract | Smell | Main | Sonar only |
| S2639 | method argument wrongly used as a regex | Bug | Main | Sonar only |
| S2654 | own threads inside an enterprise container | Bug | Main | Sonar only |
| S2674 | ignored count from a stream read | Bug | Main | Sonar only |
| S2675 | synchronized `readObject` | Smell | Main | Sonar only |
| S2676 | absolute value or negation of a minimum value | Bug | Main | Error Prone `MathAbsoluteNegative` |
| S2677 | discarded `read` or `readLine` result | Bug | Main | Sonar only |
| S2681 | indented lines outside an unbraced block | Smell | Main | Sonar only |
| S2692 | `indexOf` compared with `> 0` | Smell | Main | Sonar only |
| S2693 | thread started in a constructor | Smell | Main | Page: Design |
| S2694 | inner class that could be static | Smell | Main | Error Prone `ClassCanBeStatic` |
| S2695 | invalid JDBC parameter or column index | Bug | Main | Sonar only |
| S2696 | instance method writing a static field | Smell | Main | Page: Design |
| S2698 | assertion without a message | Smell | Tests | Sonar only |
| S2699 | test without an assertion | Smell | Tests | Page: Tests |
| S2701 | assertion on a literal | Smell | Tests | Page: Tests |
| S2718 | slow date truncation helper | Smell | Main | Sonar only |
| S2737 | catch that only rethrows | Smell | Main | Page: Errors |
| S2757 | mistyped operator such as `=+` | Bug | Main | Sonar only |
| S2761 | repeated unary operator | Bug | Main | Sonar only |
| S2786 | redundant `static` on a nested enum | Smell | Main | Sonar only |
| S2789 | null where an `Optional` is expected | Bug | Main | Sonar only |
| S2864 | `keySet` loop that looks up each value | Smell | Main | Sonar only |
| S2885 | thread-unsafe object in a static field | Bug | Main | Error Prone `DateFormatConstant` + Page: Design |
| S2886 | only one of a getter and setter synchronized | Bug | Main | Page: Design |
| S2924 | JUnit 4 rules instead of manual set-up | Smell | Tests | Sonar only |
| S2925 | sleeping in a test | Smell | Tests | Page: Tests |
| S2959 | needless semicolon | Smell | Main | Formatter |
| S2970 | unfinished assertion | Smell | Tests | Sonar only |
| S2972 | long inner class | Smell | Main | Page: Design |
| S2973 | escaped Unicode character | Smell | Main | Error Prone `UnicodeEscape` |
| S2974 | class with private constructors that is not final | Smell | Main | Sonar only |
| S2975 | overriding `clone` | Smell | Main | Sonar only |
| S3008 | static field naming | Smell | Both | Sonar only |
| S3010 | static field set in a constructor | Smell | Main | Error Prone `StaticAssignmentInConstructor` + Page: Design |
| S3011 | reflection that bypasses access control | Smell | Main | Sonar only |
| S3012 | array or list copied by loop | Smell | Main | Sonar only |
| S3014 | `ThreadGroup` | Smell | Main | Page: Design |
| S3020 | `toArray` given the wrong array type | Bug | Main | Error Prone `CollectionToArraySafeParameter` |
| S3024 | concatenation inside `append` | Smell | Main | Sonar only |
| S3030 | too many static imports | Smell | Main | Sonar only |
| S3032 | `getClassLoader` in an enterprise container | Bug | Main | Sonar only |
| S3033 | builder emptiness checked through a string | Smell | Main | Sonar only |
| S3034 | signed byte in a bit shift | Bug | Main | Sonar only |
| S3037 | record accessor used before the field is set | Bug | Main | Error Prone `RecordAccessorInCompactConstructor` |
| S3038 | redundant abstract method | Smell | Main | Sonar only |
| S3039 | string index out of bounds | Bug | Main | Sonar only |
| S3042 | `writeObject` as the only synchronized method | Smell | Main | Sonar only |
| S3046 | `wait` while holding several locks | Bug | Main | Page: Design |
| S3047 | several loops over the same set | Smell | Main | Sonar only |
| S3051 | `main` with the wrong signature | Smell | Main | Sonar only |
| S3052 | field set to its default value | Smell | Main | Sonar only |
| S3063 | builder whose content is never used | Smell | Main | Sonar only |
| S3064 | lazy field published before it is ready | Bug | Main | Page: Design |
| S3066 | mutable field in an enum | Smell | Main | Page: Design |
| S3077 | `volatile` on an object or array | Bug | Main | Page: Design |
| S3078 | compound operation on a `volatile` | Bug | Main | Error Prone `NonAtomicVolatileUpdate` + Page: Design |
| S3242 | parameter type narrower than needed | Smell | Main | Error Prone `NonApiType` |
| S3252 | static member reached through a subclass | Smell | Main | Sonar only |
| S3254 | annotation argument equal to its default | Smell | Main | Sonar only |
| S3305 | field injection in a configuration class | Smell | Main | Page: Design |
| S3306 | field injection | Bug | Main | Page: Design |
| S3329 | predictable CBC initialization vector | Vulnerability | Main | Page: Design |
| S3330 | cookie without `HttpOnly` | Vulnerability | Main | Page: Design |
| S3346 | side effect inside `assert` | Bug | Main | Sonar only |
| S3358 | nested ternary | Smell | Main | Page: Design |
| S3366 | `this` escaping from a constructor | Smell | Main | Sonar only |
| S3398 | private method used only by an inner class | Smell | Main | Sonar only |
| S3400 | method that only returns a constant | Smell | Main | Sonar only |
| S3414 | test outside the test folder | Smell | Main | Sonar only |
| S3415 | expected and actual swapped in an assertion | Smell | Tests | Sonar only |
| S3416 | logger named after another class | Smell | Main | Sonar only |
| S3436 | value-based object used as a lock | Bug | Main | Page: Design |
| S3437 | value-based object serialized | Smell | Main | Sonar only |
| S3457 | sloppy format string | Smell | Both | Error Prone `FormatString` |
| S3551 | override that drops synchronization | Bug | Main | Page: Design |
| S3553 | `Optional` parameter | Smell | Main | Page: Types and data |
| S3577 | test class naming | Smell | Tests | Sonar only |
| S3578 | test method naming | Smell | Tests | Sonar only |
| S3599 | double-brace initialization | Bug | Main | Error Prone `DoubleBraceInitialization` |
| S3626 | redundant jump statement | Smell | Main | Error Prone `ReturnAtTheEndOfVoidFunction` |
| S3631 | primitive array streamed through boxing | Smell | Main | Sonar only |
| S3658 | test catching instead of throwing | Smell | Tests | Sonar only |
| S3688 | classes banned by configuration | Smell | Main | Sonar only |
| S3706 | stream opened only for `forEach` | Smell | Both | Sonar only |
| S3725 | slow `Files.exists` on Java 8 | Smell | Main | Sonar only |
| S3740 | raw generic type | Smell | Main | Sonar only |
| S3749 | Spring member that is not injected | Smell | Main | Page: Design |
| S3750 | scope annotation on a controller | Bug | Main | Sonar only |
| S3751 | private request-mapping method | Smell | Main | Sonar only |
| S3752 | route open to every HTTP method | Vulnerability | Main | Sonar only |
| S3753 | session attributes never completed | Bug | Main | Sonar only |
| S3776 | high cognitive complexity | Smell | Main | Page: Design |
| S3864 | `Stream.peek` | Smell | Main | Sonar only |
| S3878 | array created for a varargs call | Smell | Main | Sonar only |
| S3923 | conditional whose branches are all the same | Bug | Main | Error Prone `DuplicateBranches` |
| S3937 | irregular digit grouping | Smell | Main | Sonar only |
| S3949 | calculation that overflows | Bug | Both | Sonar only |
| S3972 | `if` on the line of a previous block | Smell | Main | Formatter |
| S3973 | unbraced line with misleading indentation | Smell | Main | Formatter |
| S3981 | impossible size comparison | Bug | Main | Error Prone `SizeGreaterThanOrEqualsZero` |
| S3984 | exception created but not thrown | Bug | Main | Error Prone `DeadException` |
| S3985 | unused private class | Smell | Main | Sonar only |
| S3986 | week-year date pattern | Bug | Main | Error Prone `MisusedWeekYear` |
| S4011 | constructors banned by configuration | Smell | Main | Sonar only |
| S4030 | collection filled but never read | Smell | Both | Sonar only |
| S4032 | package with only `package-info.java` | Smell | Main | Sonar only |
| S4034 | stream chain that has a simpler form | Smell | Main | Sonar only |
| S4036 | command found through `PATH` | Vulnerability | Main | Page: Design |
| S4042 | `File.delete` instead of `Files.delete` | Smell | Main | Sonar only |
| S4065 | `ThreadLocal` subclass instead of `withInitial` | Smell | Main | Sonar only |
| S4087 | redundant `close()` | Smell | Main | Sonar only |
| S4143 | map entry overwritten at once | Bug | Main | Sonar only |
| S4144 | two methods with the same body | Smell | Both | Sonar only |
| S4174 | local constant naming | Smell | Main | Sonar only |
| S4201 | null check beside `instanceof` | Smell | Main | Sonar only |
| S4248 | regex compiled again on each call | Smell | Main | Sonar only |
| S4266 | redundant `collect` | Smell | Main | Sonar only |
| S4274 | `assert` used to validate public parameters | Smell | Main | Sonar only |
| S4275 | getter or setter using the wrong field | Bug | Main | Sonar only |
| S4276 | functional interface that boxes | Smell | Main | Sonar only |
| S4347 | predictable seed for a secure generator | Vulnerability | Main | Page: Design |
| S4348 | `iterator()` returning `this` | Bug | Main | Error Prone `IterableAndIterator` |
| S4349 | output stream without a bulk write | Smell | Main | Sonar only |
| S4351 | overloaded `compareTo` | Bug | Main | Sonar only |
| S4423 | weak TLS version | Vulnerability | Main | Page: Design |
| S4425 | `toHexString` used for byte strings | Smell | Main | Sonar only |
| S4426 | short cryptographic key | Vulnerability | Main | Page: Design |
| S4433 | LDAP connection without authentication | Vulnerability | Main | Sonar only |
| S4434 | LDAP lookup that deserializes objects | Vulnerability | Main | Sonar only |
| S4454 | `equals` parameter marked non-null | Smell | Main | Sonar only |
| S4488 | generic request mapping instead of `@GetMapping` | Smell | Main | Sonar only |
| S4502 | CSRF protection disabled | Vulnerability | Main | Page: Design |
| S4507 | debug features in production | Vulnerability | Main | Sonar only |
| S4512 | bean filled from untrusted input | Vulnerability | Main | Sonar only |
| S4517 | `read()` returning a signed byte | Bug | Main | Sonar only |
| S4524 | `default` not last | Smell | Main | Sonar only |
| S4544 | unsafe Jackson typing | Vulnerability | Main | Sonar only |
| S4551 | enums compared with `equals` | Smell | Main | Sonar only |
| S4601 | security URL patterns in the wrong order | Vulnerability | Main | Sonar only |
| S4602 | component scan of the default package | Bug | Main | Sonar only |
| S4605 | Spring bean outside the component scan | Smell | Main | Sonar only |
| S4635 | substring made only to search it | Smell | Main | Sonar only |
| S4682 | nullable annotation on a primitive | Smell | Main | Sonar only |
| S4684 | request bound straight to a persistent entity | Vulnerability | Main | Sonar only |
| S4719 | charset given by name | Smell | Main | Error Prone `StringCharset` |
| S4738 | Guava where the JDK has an equivalent | Smell | Both | Sonar only |
| S4790 | weak hash algorithm | Vulnerability | Main | Page: Design |
| S4830 | certificate checks disabled | Vulnerability | Main | Page: Design |
| S4838 | loop variable typed wider than the elements | Smell | Main | Sonar only |
| S4925 | manual JDBC driver loading | Smell | Main | Sonar only |
| S4926 | `serialVersionUID` declared without need | Smell | Main | Sonar only |
| S4929 | input stream without a bulk read | Smell | Main | Sonar only |
| S4968 | type bounded by a final class | Smell | Main | Sonar only |
| S4970 | catch block hidden by a parent type | Smell | Main | Sonar only |
| S4973 | strings or wrappers compared with `==` | Bug | Main | Error Prone `ReferenceEquality` |
| S4977 | type parameter hiding another | Smell | Main | Error Prone `TypeParameterShadowing` |
| S5122 | permissive cross-origin policy | Vulnerability | Main | Sonar only |
| S5128 | validation annotations that do not cascade | Smell | Main | Sonar only |
| S5164 | `ThreadLocal` never cleaned | Bug | Main | Sonar only |
| S5194 | old switch that could be an expression | Smell | Main | Error Prone `StatementSwitchToExpressionSwitch` |
| S5247 | HTML escaping disabled | Vulnerability | Main | Page: Design |
| S5261 | ambiguous `else` | Smell | Main | Sonar only |
| S5301 | message broker accepting any class | Vulnerability | Main | Sonar only |
| S5320 | Android: broadcast without a permission | Vulnerability | Main | Sonar only |
| S5322 | Android: receiver without a permission | Vulnerability | Main | Sonar only |
| S5324 | Android: sensitive data on external storage | Vulnerability | Main | Sonar only |
| S5329 | collection constructor passed as a function | Smell | Main | Sonar only |
| S5332 | clear-text protocol | Vulnerability | Main | Page: Design |
| S5344 | passwords stored with a weak hash | Vulnerability | Main | Page: Design |
| S5361 | `replaceAll` without a regex | Smell | Main | Sonar only |
| S5411 | boxed boolean in a condition | Smell | Main | Sonar only |
| S5413 | removing from a list in a rising loop | Smell | Main | Sonar only |
| S5443 | temporary file in a shared folder | Vulnerability | Main | Sonar only |
| S5445 | insecure temporary file creation | Vulnerability | Main | Sonar only |
| S5527 | host name not checked in TLS | Vulnerability | Main | Page: Design |
| S5542 | insecure cipher mode or padding | Vulnerability | Main | Page: Design |
| S5547 | weak cipher | Vulnerability | Main | Page: Design |
| S5612 | long lambda | Smell | Main | Page: Design |
| S5659 | unsigned or weakly signed token | Vulnerability | Main | Page: Design |
| S5663 | text block for a one-line string | Smell | Main | Sonar only |
| S5664 | mixed whitespace in a text block | Smell | Main | Sonar only |
| S5665 | needless escapes in a text block | Smell | Main | Sonar only |
| S5669 | ambiguous varargs argument | Smell | Main | Sonar only |
| S5673 | generic `@Component` on a specialised bean | Smell | Both | Sonar only |
| S5679 | XML parser setting that allows an authentication bypass | Vulnerability | Main | Sonar only |
| S5689 | response that reveals software versions | Vulnerability | Main | Sonar only |
| S5693 | no limit on request size | Vulnerability | Main | Sonar only |
| S5738 | use of code marked for removal | Smell | Both | Sonar only |
| S5776 | JUnit 4 exception rule mixed with other assertions | Smell | Tests | Page: Tests |
| S5777 | expected exception declared on `@Test` | Smell | Tests | Page: Tests |
| S5778 | several calls in an exception lambda | Smell | Tests | Page: Tests |
| S5779 | assertion error caught by the test | Bug | Tests | Sonar only |
| S5783 | several calls that may throw the expected checked exception | Bug | Tests | Page: Tests |
| S5785 | generic assertion where a specific one exists | Smell | Tests | Page: Tests |
| S5786 | JUnit test method that is not package-private | Smell | Tests | Sonar only |
| S5790 | inner test class without `@Nested` | Bug | Tests | Sonar only |
| S5793 | JUnit 4 annotations | Smell | Tests | Sonar only |
| S5803 | test-only member used in production | Smell | Main | Sonar only |
| S5804 | login that reveals which users exist | Vulnerability | Main | Sonar only |
| S5808 | authorization that always grants | Vulnerability | Main | Sonar only |
| S5810 | test silently ignored because of its signature | Bug | Tests | Sonar only |
| S5826 | JUnit set-up method without its annotation | Smell | Tests | Sonar only |
| S5831 | AssertJ configuration never applied | Bug | Tests | Sonar only |
| S5833 | AssertJ description set after the assertion | Bug | Tests | Sonar only |
| S5838 | AssertJ assertion with a more specific form | Smell | Tests | Page: Tests |
| S5841 | AssertJ check that passes on an empty collection | Bug | Tests | Sonar only |
| S5842 | regex: repetition that matches nothing | Bug | Main | Sonar only |
| S5843 | regex: too complex | Smell | Main | Sonar only |
| S5845 | assertion between unrelated types | Bug | Tests | Sonar only |
| S5846 | regex: empty line in multiline mode | Smell | Main | Sonar only |
| S5850 | regex: alternatives mixed with anchors | Bug | Main | Sonar only |
| S5852 | regex: exponential backtracking | Vulnerability | Main | Sonar only |
| S5853 | AssertJ assertions that could be chained | Smell | Tests | Sonar only |
| S5854 | regex: characters needing canonical equivalence | Smell | Main | Sonar only |
| S5855 | regex: redundant alternative | Bug | Main | Sonar only |
| S5856 | regex: invalid syntax | Bug | Main | Error Prone `InvalidPatternSyntax` |
| S5857 | regex: reluctant quantifier instead of a class | Smell | Main | Sonar only |
| S5860 | regex: unused group name | Smell | Main | Sonar only |
| S5863 | assertion comparing a value with itself | Bug | Tests | Sonar only |
| S5866 | regex: case-insensitive without Unicode | Bug | Main | Sonar only |
| S5867 | regex: ASCII-only character class | Smell | Main | Sonar only |
| S5868 | regex: multi-code-point character in a class | Bug | Main | Sonar only |
| S5869 | regex: duplicate character in a class | Smell | Main | Sonar only |
| S5876 | session kept across login | Vulnerability | Main | Sonar only |
| S5917 | date format mixing year and week | Bug | Main | Sonar only |
| S5958 | AssertJ exception check with no further check | Smell | Tests | Sonar only |
| S5960 | assertion in production code | Bug | Main | Sonar only |
| S5961 | too many assertions in one test | Smell | Tests | Sonar only |
| S5967 | conflicting test annotations | Bug | Tests | Sonar only |
| S5969 | mocking nearly every method of a class | Smell | Tests | Page: Tests |
| S5970 | raw checks on a Spring model and view | Smell | Tests | Sonar only |
| S5973 | unstable test, such as a retry | Smell | Tests | Page: Tests |
| S5976 | near-identical tests | Smell | Tests | Page: Tests |
| S5977 | random test data | Smell | Tests | Page: Tests |
| S5979 | Mockito annotations never initialized | Bug | Tests | Sonar only |
| S5993 | public constructor in an abstract class | Smell | Main | Sonar only |
| S5994 | regex: possessive quantifier that always fails | Bug | Main | Sonar only |
| S5996 | regex: boundary that never matches | Bug | Main | Sonar only |
| S5998 | regex: stack overflow on long input | Bug | Main | Sonar only |
| S6001 | regex: back reference to an unmatched group | Bug | Main | Sonar only |
| S6002 | regex: contradictory lookahead | Bug | Main | Sonar only |
| S6019 | regex: reluctant quantifier with no effect | Smell | Main | Sonar only |
| S6035 | regex: alternation of single characters | Smell | Main | Sonar only |
| S6068 | needless `eq()` matchers in Mockito | Smell | Tests | Sonar only |
| S6070 | regex: invalid control escape | Bug | Main | Sonar only |
| S6073 | matchers mixed with raw values in Mockito | Bug | Tests | Sonar only |
| S6103 | AssertJ consumer without an assertion | Bug | Tests | Sonar only |
| S6104 | `computeIf...` used to store null | Bug | Main | Sonar only |
| S6126 | multi-line concatenation instead of a text block | Smell | Both | Sonar only |
| S6201 | `instanceof` followed by a cast | Smell | Main | Error Prone `PatternMatchingInstanceof` |
| S6202 | `isInstance` on a known class | Smell | Main | Sonar only |
| S6203 | text block inside a complex expression | Smell | Main | Sonar only |
| S6204 | collector instead of `Stream.toList()` | Smell | Both | Sonar only |
| S6205 | redundant block or `yield` in an arrow case | Smell | Main | Sonar only |
| S6206 | plain immutable class that could be a record | Smell | Main | Page: Types and data |
| S6207 | redundant record member | Smell | Main | Sonar only |
| S6208 | stacked case labels | Smell | Both | Sonar only |
| S6209 | record member that serialization ignores | Bug | Main | Sonar only |
| S6211 | record accessor that changes the value | Smell | Main | Sonar only |
| S6212 | local type that could be `var` | Smell | Main | Sonar only |
| S6213 | restricted word used as a name | Smell | Both | Sonar only |
| S6216 | reflection to change a record's field | Bug | Main | Sonar only |
| S6217 | redundant `permits` | Smell | Main | Sonar only |
| S6218 | record with an array and default `equals` | Bug | Main | Error Prone `ArrayRecordComponent` |
| S6219 | redundant `serialVersionUID` in a record | Smell | Main | Sonar only |
| S6241 | AWS: client without an explicit region | Smell | Main | Sonar only |
| S6242 | AWS: client without an explicit credentials provider | Smell | Main | Sonar only |
| S6243 | AWS: resource created on every Lambda call | Smell | Main | Sonar only |
| S6244 | AWS: builder form instead of a consumer | Smell | Main | Sonar only |
| S6246 | AWS: Lambda calling a Lambda synchronously | Smell | Main | Sonar only |
| S6262 | AWS: region as a literal | Smell | Main | Page: Design |
| S6263 | AWS: long-lived access keys | Vulnerability | Main | Page: Design |
| S6288 | Android: key usable without user authentication | Vulnerability | Main | Sonar only |
| S6293 | Android: biometric check not bound to a key | Vulnerability | Main | Sonar only |
| S6301 | Android: database key exposed | Vulnerability | Main | Sonar only |
| S6326 | regex: several literal spaces | Smell | Main | Sonar only |
| S6331 | regex: empty group | Smell | Main | Sonar only |
| S6353 | regex: longer form than needed | Smell | Main | Sonar only |
| S6355 | deprecation without details | Smell | Main | Sonar only |
| S6363 | Android: web view with file access | Vulnerability | Main | Sonar only |
| S6395 | regex: needless non-capturing group | Smell | Main | Sonar only |
| S6396 | regex: needless quantifier | Smell | Main | Sonar only |
| S6397 | regex: class with one character | Smell | Main | Sonar only |
| S6411 | map key that is not comparable | Smell | Main | Sonar only |
| S6418 | hard-coded secret | Vulnerability | Main | Page: Design |
| S6432 | reused counter-mode initialization vector | Vulnerability | Main | Page: Design |
| S6437 | hard-coded credentials passed to an API | Vulnerability | Main | Page: Design |
| S6485 | hash collection sized by constructor | Smell | Main | Sonar only |
| S6539 | class that depends on too much | Smell | Main | Page: Design |
| S6665 | redundant nullability annotation | Smell | Both | Sonar only |
| S6804 | `@Value` holding a plain string | Smell | Main | Sonar only |
| S6806 | Spring: invalid model attribute name | Bug | Main | Sonar only |
| S6809 | Spring: proxied method called through `this` | Smell | Main | Page: Design |
| S6810 | Spring: async method with another return type | Bug | Main | Sonar only |
| S6813 | Spring: field injection | Smell | Main | Page: Design |
| S6814 | Spring: optional parameter of primitive type | Smell | Main | Sonar only |
| S6816 | Spring: nullable injection without a default | Bug | Main | Sonar only |
| S6817 | Spring: `@Async` in a configuration class | Bug | Main | Sonar only |
| S6818 | Spring: several autowired constructors | Bug | Main | Sonar only |
| S6829 | Spring: several constructors, none marked | Smell | Main | Sonar only |
| S6830 | Spring: bean naming | Smell | Main | Sonar only |
| S6831 | Spring: `@Qualifier` on a bean method | Bug | Main | Sonar only |
| S6832 | Spring: short-lived bean inside a singleton | Smell | Main | Sonar only |
| S6833 | Spring: controller that should be a REST controller | Smell | Main | Sonar only |
| S6837 | Spring: redundant `@ResponseBody` | Smell | Main | Sonar only |
| S6838 | Spring: bean method called without a proxy | Bug | Main | Sonar only |
| S6856 | Spring: path variable not bound | Bug | Main | Sonar only |
| S6857 | Spring: invalid expression | Bug | Main | Sonar only |
| S6863 | Spring: wrong HTTP status | Bug | Main | Sonar only |
| S6876 | list reversed only to iterate | Smell | Main | Sonar only |
| S6877 | reversed copy where a view is enough | Smell | Main | Sonar only |
| S6878 | record fields read one by one | Smell | Main | Sonar only |
| S6880 | `if` chain that could be a switch | Smell | Main | Sonar only |
| S6881 | blocking task on a platform thread | Bug | Main | Sonar only |
| S6885 | hand-written clamp | Smell | Main | Sonar only |
| S6889 | Android: sensor not released | Smell | Main | Sonar only |
| S6891 | Android: exact alarms | Smell | Main | Sonar only |
| S6898 | Android: high frame rate | Smell | Main | Sonar only |
| S6901 | platform-thread settings on a virtual thread | Bug | Main | Page: Design |
| S6904 | eager JPA fetching | Smell | Main | Sonar only |
| S6905 | query selecting every column | Smell | Main | Sonar only |
| S6906 | `synchronized` inside a virtual thread | Bug | Main | Page: Design |
| S6909 | constant JDBC parameter set in a loop | Smell | Main | Sonar only |
| S6912 | JDBC statements not batched | Smell | Main | Sonar only |
| S6913 | clamp with an inverted range | Bug | Main | Sonar only |
| S6914 | Android: location source that drains the battery | Smell | Main | Sonar only |
| S6915 | `indexOf` with an invalid range | Bug | Main | Sonar only |
| S6916 | `if` inside a pattern case | Smell | Main | Sonar only |
| S6923 | Android: gyroscope use | Smell | Main | Sonar only |
| S6926 | Android: Bluetooth power mode | Smell | Main | Sonar only |
| S7158 | string length compared with zero | Smell | Both | Sonar only |
| S7177 | Spring: `@DirtiesContext` mode at the wrong level | Smell | Tests | Sonar only |
| S7178 | Spring: injection into a static field | Smell | Main | Page: Design |
| S7179 | Spring: conflicting cache annotations | Smell | Main | Sonar only |
| S7180 | Spring: cache annotation on an interface | Smell | Main | Sonar only |
| S7183 | Spring: `@InitBinder` with a result | Smell | Both | Sonar only |
| S7184 | Spring: scheduled method with parameters | Bug | Both | Sonar only |
| S7185 | Spring: event listener with several parameters | Bug | Both | Sonar only |
| S7186 | Spring: page result without a page request | Smell | Both | Sonar only |
| S7190 | Spring: transaction test hook with the wrong signature | Smell | Tests | Sonar only |
| S7409 | Android: native methods exposed to web content | Vulnerability | Both | Sonar only |
| S7435 | Android: persistent device identifiers | Vulnerability | Both | Sonar only |
| S7438 | bit mask that can never match | Bug | Both | Sonar only |
| S7466 | unnamed variable with an explicit type | Smell | Both | Sonar only |
| S7467 | unused exception variable that could be unnamed | Smell | Both | Sonar only |
| S7474 | Markdown, HTML and Javadoc mixed in comments | Smell | Both | Sonar only |
| S7475 | type given for an unused record component | Smell | Both | Sonar only |
| S7476 | wrong number of comment slashes | Smell | Both | Sonar only |
| S7477 | class-file API: unchanged name repeated | Smell | Both | Sonar only |
| S7478 | class-file API: `build` used to transform | Smell | Both | Sonar only |
| S7479 | class-file API: longer form for a method body | Smell | Both | Sonar only |
| S7481 | gatherer: sequential form not used | Smell | Both | Sonar only |
| S7482 | gatherer: initializer without state | Smell | Both | Sonar only |
| S7629 | gatherer: default finisher passed | Smell | Both | Sonar only |
| S8218 | time unit an `Instant` does not support | Bug | Both | Error Prone `InstantTemporalUnit` |
| S8220 | implicit time zone in a conversion | Bug | Main | Sonar only |
| S8346 | `++` or `--` on a floating-point value | Smell | Both | Sonar only |
| S8432 | ignored `ScopedValue.where` result | Smell | Both | Sonar only |
| S8433 | validation after `super()` that could come first | Smell | Both | Sonar only |
| S8444 | too much logic before `super()` | Smell | Both | Sonar only |
| S8445 | import grouping with module imports | Smell | Both | Sonar only |
| S8446 | several `main` methods | Smell | Both | Sonar only |
| S8447 | parent constructor using an unset subclass field | Bug | Both | Sonar only |
| S8450 | `BufferedReader` where `IO.readln` is enough | Smell | Both | Sonar only |
| S8465 | scoped value not kept in a stable field | Bug | Both | Sonar only |
| S8469 | prompt printed separately from `IO.readln` | Smell | Both | Sonar only |
| S8491 | Javadoc comment attached to nothing | Smell | Both | Error Prone `NotJavadoc` |
| S8688 | `now()` without a zone or clock | Smell | Main | Error Prone `JavaTimeDefaultTimeZone` + Page: Design |
| S8692 | system clock in a test | Smell | Tests | Page: Tests |
| S8694 | number where `Month` or `DayOfWeek` fits | Smell | Both | Sonar only |
| S8695 | roundabout creation of a time value | Smell | Both | Sonar only |
| S8696 | value-based objects compared with `==` | Bug | Both | Error Prone `ReferenceEquality` |
| S8700 | duration computed without a time zone | Bug | Both | Sonar only |
| S8714 | `try`/`fail`/`catch` instead of an exception assertion | Smell | Tests | Page: Tests |
| S8715 | JUnit 4 assertions in a Jupiter test | Smell | Tests | Sonar only |
| S8745 | several lifecycle methods of one kind | Bug | Tests | Sonar only |
| S8786 | regex: polynomial backtracking | Smell | Both | Sonar only |
| S8908 | Quarkus: cached method without a result | Smell | Both | Sonar only |
| S8909 | Quarkus: cache key generator that cannot be created | Bug | Main | Sonar only |
| S8910 | Cassandra mapper without a DAO factory | Smell | Both | Sonar only |
| S8911 | Quarkus: invalid startup method | Bug | Main | Sonar only |
| S8912 | Quarkus: credentials provider removed at build | Bug | Both | Sonar only |
| S8913 | Quarkus: implemented Panache resource interface | Smell | Both | Sonar only |
| S8924 | Mockito methods without static import | Smell | Tests | Sonar only |
| S8947 | final JPA entity or method | Bug | Main | Sonar only |
| S8948 | one-to-many relation without a mapping | Smell | Both | Sonar only |
| S8954 | validation annotation on a static field | Bug | Both | Sonar only |
| S8975 | ignored result of `merge()` | Bug | Main | Sonar only |
| S8983 | state kept in a stateless session bean | Bug | Main | Page: Design |
| S8989 | transaction without a rollback rule for checked exceptions | Smell | Main | Sonar only |
| S9015 | Mockito: mock created by hand beside the extension | Smell | Tests | Sonar only |
| S9016 | Mockito: mock created inside a stub | Smell | Tests | Sonar only |
| S9017 | Mockito: unfinished stub | Bug | Tests | Sonar only |
| S9021 | Spring: final configuration class | Bug | Main | Sonar only |
| S9024 | Mockito: test subject built by hand | Smell | Tests | Sonar only |
| S9068 | Quarkus: singleton instead of application scope | Smell | Both | Sonar only |
| S9130 | read result cast before the end check | Bug | Main | Sonar only |
| S9132 | maximum size set on a scheduled pool | Smell | Both | Sonar only |
| S9133 | approximated mathematical constant | Smell | Main | Sonar only |
| S9142 | statement prepared inside a loop | Smell | Both | Sonar only |
| S9146 | unsafe XML-RPC extensions | Vulnerability | Both | Sonar only |
| S9147 | `==` with NaN | Bug | Both | Error Prone `EqualsNaN` |
| S9148 | hand-written floating-point comparison | Bug | Both | Sonar only |
| S9149 | static method hiding a parent's | Smell | Both | Sonar only |
| S9341 | Spring: redundant annotation | Smell | Both | Sonar only |
| S9342 | archive entry closed without content | Bug | Main | Sonar only |
| S9344 | bitwise AND with zero | Bug | Both | Sonar only |
| S9345 | throwing constructor open to a finalizer attack | Vulnerability | Main | Sonar only |
| S9346 | int used as a timestamp | Bug | Main | Sonar only |
| S9350 | `equals` comparing different members | Bug | Main | Error Prone `EqualsWrongThing` |
| S9351 | `equals` on `BigDecimal` | Bug | Both | Error Prone `BigDecimalEquals` |
| S9352 | Spring: ambiguous bean | Bug | Both | Sonar only |
| S9353 | bare `.` used as a regex | Bug | Both | Error Prone `BareDotMetacharacter` |
| S9354 | comparator that subtracts | Bug | Both | Error Prone `BadComparable` |
| S9355 | plain comment holding Javadoc tags | Smell | Both | Error Prone `AlmostJavadoc` |
| S9357 | anonymous class for a functional interface | Smell | Both | Sonar only |
| S9358 | same operation in both branches of a conditional | Smell | Both | Sonar only |
| S9359 | digit after an octal escape | Smell | Both | Sonar only |
| S9361 | duplicate key or element in an immutable factory | Bug | Main | Error Prone `DistinctVarargsChecker` |
| S9362 | `hashCode` using fields `equals` ignores | Bug | Main | Error Prone `InconsistentHashCode` |
| S9363 | unknown time-zone ID falling back to GMT | Bug | Both | Error Prone `InvalidTimeZoneID` |
| S9364 | variable shared between switch cases | Smell | Main | Sonar only |
| S9365 | copy constructor missing a field | Bug | Main | Sonar only |
| S9366 | duration conversion with another unit | Bug | Both | Error Prone `DurationToLongTimeUnit` |
| S9386 | double literal cast to float | Smell | Both | Sonar only |
| S9387 | TestNG: Javadoc tags instead of annotations | Smell | Tests | Sonar only |
| S9388 | TestNG: data provider with the wrong type | Bug | Tests | Sonar only |
| S9389 | TestNG: duplicate data provider name | Bug | Tests | Sonar only |
| S9390 | hand-written null-safe equality | Smell | Both | Sonar only |
| S9391 | loop that could be a stream | Smell | Main | Sonar only |
| S9392 | redundant range check | Smell | Both | Sonar only |
| S9393 | `Duration.get` with an unsupported unit | Bug | Both | Error Prone `DurationGetTemporalUnit` |
| S9394 | `equals` between character sequences | Bug | Both | Error Prone `UndefinedEquals` |
| S9395 | implicit conversion that loses precision | Smell | Both | Sonar only |
| S9396 | inner class field hiding an outer one | Smell | Both | Sonar only |
| S9397 | `String.format` where simpler code works | Smell | Both | Sonar only |
| S9398 | class declared inside an interface | Smell | Main | Sonar only |
| S9399 | instance field guarded by a static lock | Smell | Both | Page: Design |
| S9400 | method reference that is not a valid comparator | Bug | Both | Sonar only |
| S9401 | boxed keys in an `IdentityHashMap` | Bug | Both | Error Prone `IdentityHashMapBoxing` |
| S9402 | sorted collection of unordered elements | Bug | Both | Sonar only |
| S9403 | `Arrays.fill` with the wrong type | Bug | Both | Error Prone `ArrayFillIncompatibleType` |
| S9404 | `Optional` around a collection, map or array | Smell | Main | Sonar only |
| S9411 | loop that could be `List.replaceAll` | Smell | Both | Sonar only |
| S9412 | `Collections.sort` instead of `List.sort` | Smell | Both | Sonar only |
| S9413 | formatting before a method that formats | Smell | Both | Sonar only |
| S9427 | `assert` statement in a test | Bug | Tests | Sonar only |
| S9428 | `MessageDigest` kept in a field | Bug | Both | Sonar only |
| S9433 | empty string added to convert a value | Smell | Both | Sonar only |
| S9434 | needless qualified `this` | Smell | Both | Sonar only |
| S9435 | negated ternary condition | Smell | Both | Sonar only |
| S9436 | several loggers in one class | Bug | Main | Sonar only |
| S9437 | `getInstance()` returning a new object | Bug | Both | Sonar only |
| S9438 | private field that could be final | Smell | Main | Page: Design |
| S9439 | long form of an array initializer | Smell | Both | Sonar only |
