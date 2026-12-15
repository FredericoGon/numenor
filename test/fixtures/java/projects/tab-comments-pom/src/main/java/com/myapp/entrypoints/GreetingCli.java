package com.myapp.entrypoints;

import com.myapp.adapters.memory.InMemoryGreetingRepository;
import com.myapp.core.GreetUseCase;
import com.myapp.core.Greeting;

/** CLI entrypoint wiring the in-memory adapter into the use case. */
public class GreetingCli {

    private final GreetUseCase useCase;

    /** Creates the entrypoint with default wiring. */
    public GreetingCli() {
        this.useCase = new GreetUseCase(new InMemoryGreetingRepository());
    }

    /**
     * Runs the greeting command.
     *
     * @param recipient recipient name
     * @return greeting message
     */
    public String run(String recipient) {
        Greeting greeting = useCase.greet(recipient);
        return greeting.message();
    }
}
