package com.myapp.adapters.memory;

import com.myapp.core.Greeting;
import com.myapp.core.GreetingRepository;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import org.jspecify.annotations.Nullable;

/** In-memory adapter implementing {@link GreetingRepository}. */
public class InMemoryGreetingRepository implements GreetingRepository {

    private final Map<String, GreetingEntity> store = new ConcurrentHashMap<>();

    @Override
    public @Nullable Greeting findByRecipient(String recipient) {
        GreetingEntity entity = store.get(recipient);
        return entity == null ? null : GreetingMapper.INSTANCE.toDomain(entity);
    }

    @Override
    public void save(Greeting greeting) {
        store.put(greeting.recipient(), GreetingMapper.INSTANCE.toEntity(greeting));
    }
}
