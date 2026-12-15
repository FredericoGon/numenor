package com.myapp.core;

import org.jspecify.annotations.Nullable;

/** Port for storing and retrieving greetings. */
public interface GreetingRepository {

    /**
     * Finds a greeting for the given recipient.
     *
     * @param recipient recipient name
     * @return stored greeting, or null if absent
     */
    @Nullable Greeting findByRecipient(String recipient);

    /**
     * Saves a greeting.
     *
     * @param greeting greeting to store
     */
    void save(Greeting greeting);
}
