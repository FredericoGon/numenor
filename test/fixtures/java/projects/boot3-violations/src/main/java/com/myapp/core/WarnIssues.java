package com.myapp.core;

/** Deliberate Error Prone default-WARN findings. */
public class WarnIssues {

    /**
     * Triggers UnusedVariable and CatchAndPrintStackTrace.
     *
     * @param input text
     * @return length
     */
    public int demo(String input) {
        int unused = 42;
        try {
            return input.length();
        } catch (RuntimeException e) {
            e.printStackTrace();
            return 0;
        }
    }

    public String toString() {
        return "WarnIssues";
    }
}
