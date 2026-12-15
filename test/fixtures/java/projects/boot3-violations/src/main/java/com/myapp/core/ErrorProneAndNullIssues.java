package com.myapp.core;

import java.util.regex.Pattern;
import org.jspecify.annotations.Nullable;

/** Deliberate Error Prone and NullAway violations in a NullMarked package. */
public class ErrorProneAndNullIssues {

    /**
     * Triggers Error Prone default ERROR (InvalidPatternSyntax) and WARN (StringSplitter).
     *
     * @param input text to split
     * @return parts
     */
    public String[] badRegexAndSplit(String input) {
        Pattern.compile("[unclosed");
        return input.split(",");
    }

    /**
     * Triggers Error Prone default ERROR (ArrayEquals).
     *
     * @param a first array
     * @param b second array
     * @return equality
     */
    public boolean badArrayEquals(int[] a, int[] b) {
        return a.equals(b);
    }

    /**
     * Triggers NullAway violation: returning null from non-null method in NullMarked package.
     *
     * @return null illegally
     */
    public String illegalNullReturn() {
        return null;
    }

    /**
     * Triggers NullAway violation: dereferencing Nullable without null check.
     *
     * @param maybe nullable string
     * @return length
     */
    public int derefNullable(@Nullable String maybe) {
        return maybe.length();
    }
}
