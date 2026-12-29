package me.vestry.repository;

import me.vestry.model.User;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.orm.jpa.DataJpaTest;
import org.springframework.test.context.ActiveProfiles;

import jakarta.persistence.EntityManager;

import java.time.Instant;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;

@DataJpaTest
@ActiveProfiles("test")
class UserRepositoryTest {

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private EntityManager entityManager;

    @Test
    void testSaveAndFindUser() {
        User user = new User("user", "password");
        
        User savedUser = userRepository.save(user);
        
        assertNotNull(savedUser.getId());
        assertEquals("user", savedUser.getUsername());
        assertEquals("password", savedUser.getPassword());
    }

    @Test
    void testFindByUsername() {
        User user = new User("user111", "password");
        userRepository.save(user);
        
        Optional<User> foundUser = userRepository.findByUsername("user111");
        
        assertTrue(foundUser.isPresent());
        assertEquals("user111", foundUser.get().getUsername());
        assertEquals("password", foundUser.get().getPassword());
    }

    @Test
    void testExistsByUsername() {
        User user = new User("alice", "password123");
        userRepository.save(user);
        
        //existent user
        assertTrue(userRepository.existsByUsername("alice"));

        //non-existent user
        assertFalse(userRepository.existsByUsername("bob"));

        // registration and login compare names ignoring case
        assertFalse(userRepository.existsByUsername("ALICE"));
        assertTrue(userRepository.existsByUsernameIgnoreCase("ALICE"));
        assertEquals(1, userRepository.findAllByUsernameIgnoreCase("Alice").size());
    }

    @Test
    void testUserDeletion() {
        User user = new User("delete_test", "password");
        User savedUser = userRepository.save(user);
        int userId = savedUser.getId();
        assertTrue(userRepository.existsById(userId));
        
        userRepository.delete(savedUser);
        
        assertFalse(userRepository.existsById(userId));
        assertFalse(userRepository.existsByUsername("delete_test"));
    }

    @Test
    void insightGateTimesAreWrittenOnlyByTheMarkUpdates() {
        int id = userRepository.saveAndFlush(new User("gate_user", "password")).getId();
        var fresh = userRepository.findInsightGate(id).orElseThrow();
        assertNull(fresh.getInputsChangedAt());
        assertNull(fresh.getReportFactsAt());
        entityManager.clear();
        User stale = userRepository.findById(id).orElseThrow();
        entityManager.clear();

        Instant changed = Instant.parse("2026-10-28T15:00:00Z");
        Instant factsAt = Instant.parse("2026-10-28T14:59:00Z");
        userRepository.markInsightInputsChanged(id, changed);
        userRepository.markInsightReportFacts(id, factsAt);
        var marked = userRepository.findInsightGate(id).orElseThrow();
        assertEquals(changed, marked.getInputsChangedAt());
        assertEquals(factsAt, marked.getReportFactsAt());

        // a User loaded before the marks (like the session's principal) is saved again later
        stale.setUsername("gate_renamed");
        userRepository.saveAndFlush(stale);
        entityManager.clear();

        assertEquals("gate_renamed", userRepository.findById(id).orElseThrow().getUsername());
        var afterSave = userRepository.findInsightGate(id).orElseThrow();
        assertEquals(changed, afterSave.getInputsChangedAt());
        assertEquals(factsAt, afterSave.getReportFactsAt());
    }

    @Test
    void findsOnlyNonDemoUsersWithPriorDayChangesAfterLastFactsCheck() {
        Instant before = Instant.parse("2026-10-29T04:00:00Z"); // start of Oct 29 in NY
        int dueNeverChecked = userRepository.saveAndFlush(new User("due_first", "pw")).getId();
        userRepository.markInsightInputsChanged(dueNeverChecked, Instant.parse("2026-10-28T20:00:00Z"));

        int dueChangedSince = userRepository.saveAndFlush(new User("due_again", "pw")).getId();
        userRepository.markInsightReportFacts(dueChangedSince, Instant.parse("2026-10-27T08:00:00Z"));
        userRepository.markInsightInputsChanged(dueChangedSince, Instant.parse("2026-10-28T15:00:00Z"));

        int alreadyChecked = userRepository.saveAndFlush(new User("checked", "pw")).getId();
        userRepository.markInsightInputsChanged(alreadyChecked, Instant.parse("2026-10-28T15:00:00Z"));
        userRepository.markInsightReportFacts(alreadyChecked, Instant.parse("2026-10-28T16:00:00Z"));

        int changedToday = userRepository.saveAndFlush(new User("today_change", "pw")).getId();
        userRepository.markInsightInputsChanged(changedToday, Instant.parse("2026-10-29T04:30:00Z"));

        User demo = new User("demo_acct", "pw");
        demo.setDemo(true);
        int demoId = userRepository.saveAndFlush(demo).getId();
        userRepository.markInsightInputsChanged(demoId, Instant.parse("2026-10-28T18:00:00Z"));

        entityManager.clear();

        var found = userRepository.findUsersDueForMorningInsights(before).stream().map(User::getId).toList();
        assertEquals(java.util.List.of(dueNeverChecked, dueChangedSince), found);
    }
}
