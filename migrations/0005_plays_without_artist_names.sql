-- Plays keep null, not [], when ListenBrainz couldn't name every Artist
UPDATE `plays` SET `artist_names` = NULL WHERE `artist_names` = '[]';
