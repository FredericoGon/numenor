package com.myapp.legacy;

import org.jspecify.annotations.Nullable;

/** Legacy class in an unmarked package. */
public class LegacyService {

    /**
     * Returning null in unmarked package: NullAway OnlyNullMarked should ignore this.
     *
     * @return null
     */
    public String legacyNullReturn() {
        return null;
    }

    /**
     * Dereferencing nullable in unmarked package: NullAway OnlyNullMarked should ignore this.
     *
     * @param maybe nullable
     * @return length
     */
    public int legacyDeref(@Nullable String maybe) {
        return maybe.length();
    }

    /**
     * Error Prone warning in legacy package (should still be reported!).
     *
     * @param text input
     * @return split parts
     */
    public String[] legacySplit(String text) {
        return text.split(",");
    }
}
