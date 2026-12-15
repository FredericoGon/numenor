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
     * Plain helper in legacy package (StringSplitter is off by default in Error Prone).
     *
     * @param text input
     * @return split parts
     */
    public String[] legacySplit(String text) {
        return text.split(",");
    }
}
