-- The offline simulator is now Socrates, and only plays in test mode.
UPDATE profiles SET name='Socrates' WHERE id='practice' AND NOT EXISTS(SELECT 1 FROM profiles WHERE name='Socrates');
PRAGMA user_version=15;
