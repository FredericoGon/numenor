package com.myapp.core;

import static org.junit.jupiter.api.Assertions.assertEquals;

import com.myapp.adapters.memory.InMemoryGreetingRepository;
import org.junit.jupiter.api.Test;

class GreetUseCaseTest {

    @Test
    void greetsRecipientAndCachesResult() {
        GreetUseCase useCase = new GreetUseCase(new InMemoryGreetingRepository());
        Greeting first = useCase.greet("World");
        Greeting second = useCase.greet("World");
        assertEquals("Hello, World!", first.message());
        assertEquals(first, second);
    }
}
