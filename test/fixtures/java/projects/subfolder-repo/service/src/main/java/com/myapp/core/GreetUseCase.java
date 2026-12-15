package com.myapp.core;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

/** Creates and stores greetings. */
@Service
public class GreetUseCase {

    private static final Logger LOG = LoggerFactory.getLogger(GreetUseCase.class);

    private final GreetingRepository repository;

    /**
     * Creates the use case.
     *
     * @param repository greeting store port
     */
    public GreetUseCase(GreetingRepository repository) {
        this.repository = repository;
    }

    /**
     * Greets a recipient, returning any stored greeting or creating a new one.
     *
     * @param recipient recipient name
     * @return the greeting
     */
    public Greeting greet(String recipient) {
        Greeting existing = repository.findByRecipient(recipient);
        if (existing != null) {
            return existing;
        }
        Greeting created = new Greeting(recipient, "Hello, " + recipient + "!");
        repository.save(created);
        LOG.info("Created greeting for {}", recipient);
        return created;
    }
}
