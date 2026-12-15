# Kikoeru
A music streaming server made for doujin voice works (ASMR). For detailed usage instructions see the [**user documentation**](https://github.com/umonaca/kikoeru-express/wiki/%E4%BD%BF%E7%94%A8%E8%AF%B4%E6%98%8E) (in Chinese).

> **About this fork.** This is the `mod` branch of [sanyav1/kikoeru-express](https://github.com/sanyav1/kikoeru-express), a fork of [Number178/kikoeru-express](https://github.com/Number178/kikoeru-express) that adds an English/Korean UI (with [kikoeru-quasar](https://github.com/sanyav1/kikoeru-quasar)) and OpenID Connect sign-in. `alpha` mirrors upstream; releases are tagged `<upstream-tag>-modN` and built as a Docker image by [kikoeru-docker](https://github.com/sanyav1/kikoeru-docker), which also documents the changes and their configuration. The rest of this README is the upstream README, translated into English.

[![unstable build status](https://github.com/umonaca/kikoeru-express/actions/workflows/build-artifacts.yml/badge.svg)](https://github.com/umonaca/kikoeru-express/actions)

### Features
- Scrapes voice work metadata from DLSite
- Mark progress, rate and review voice works
- Quickly find voice works by tag or keyword
- Sort search results by voice work metadata
- Authenticate users with JWT, or turn user authentication off
- Edit the configuration and scan the library from the web interface
- Multiple root folders per library

### Installing from source
Put all files of the SPA or PWA folder built by the kikoeru-quasar project into the `dist` folder, make sure `dist/index.html` exists, then:
```bash
# Install dependencies
npm install

# Start the server
npm start

# Express listening on http://[::]:8888
```
PWA or SPA?  
The only difference is the Service Worker. A Service Worker only runs on localhost and over HTTPS, so if you open the site remotely over HTTP, PWA and SPA behave exactly the same. In other words, if you mainly use Kikoeru for playback on mobile devices on your LAN and have no HTTPS certificate, you are effectively using the SPA either way.  
Advantages of the PWA: basic pages load with no delay, and it can be installed like a phone app with the browser's "Add to Home Screen". It is the frontend version the author uses.  
Disadvantage: after an update you need to refresh at least one extra time.  

The project is also packaged as a **Windows exe** and as a **Docker image**. For the Docker image and docker-compose, see the [**user documentation**](https://github.com/umonaca/kikoeru-express/wiki/%E4%BD%BF%E7%94%A8%E8%AF%B4%E6%98%8E) (in Chinese).  
With docker-compose you only need to adjust the mount locations in `docker-compose.yml` to match your storage paths.

### Tech stack
- axios (HTTP requests)
- express (backend server)
- sqlite3 (file-based database)
- knexjs (database access)
- knex-migrate (database migrations)
- cheerio (parses HTML into jQuery-like objects)
- jsonwebtoken (user authentication)
- socket.io (sends library scan results to the client in real time)
- lrc-file-parser (parses LRC lyric files)
- jschardet (detects text file encodings)
- child_process (Node.js child processes)
- pkg (packages into an executable)


### Project layout
```
├── routes/                  # main routes
├── config/                  # configuration files
├── covers/                  # voice work covers
├── database/                # database code
├── dist/                    # PWA built by the frontend project kikoeru-quasar
├── filesystem/              # scanning code
├── package/                 # executables packaged by pkg
├── package-macos/           # executables packaged by pkg
├── scraper/                 # scraper code
├── sqlite/                  # sqlite database files
├── static/                  # static assets
├── .gitignore               # git ignore paths
├── .dockerignore            # Docker ignore paths
├── api.js                   # adds routes and JWT middleware to the express instance
├── app.js                   # entry point
├── socket.js                # initialises socket.io
├── config.js                # creates and updates config.json; exports shared config and the upgrade lock
├── Dockerfile               # builds the Docker image
├── docker-compose.yml       # one-step environment with docker-compose
├── package.json             # npm scripts and dependencies
├── eslintrc.json            # ESLint
├── Changelog.md             # recent version history
```


### TODO
- [x] Draggable lyrics widget
- [x] Back button on sub-pages
- [x] Manual star ratings
- [x] Reviewed works first
- [x] Star ratings: frontend CRUD
- [x] Star ratings: backend CRUD
- [x] Progress page
- [x] User reviews
- [x] Fix placeholders in the spaghetti code
- [x] Upgrade sqlite etc.
- [x] Refresh metadata
- [x] Don't clean up works
- [x] Fix scan blocking
- [ ] Identify folders by ID
- [x] Tidy up routes etc.
- [ ] Unit tests, CI
- [ ] Intersection Observer
- [ ] Editable tags
- [ ] Rescan
- [ ] Dark Mode
- [ ] Refactor WorkCard and WorkDetail
- [ ] Refactor favourites with vuex
- [x] Check whether enabling foreign keys causes errors
- [ ] Import/export reviews and progress
- [ ] Refactor config and schema, add multi-user support (currently still a single-user design)
- [ ] Refactor authentication: cookies, CSRF, don't send the md5 salt to admins...
- [x] Knex error catch
- [x] Write migration scripts
- [x] Rewrite database creation (it conflicted with the migration scripts)
- [ ] Playlists (currently only one)
- [ ] Proper permissions and process supervision in Docker
- [ ] Scheduled task to refresh dynamic metadata of voice works
- [ ] Add voice works manually
- [x] First-scan bug
- [x] Scan settings

### Thanks
Most of the backend code comes from the open-source project [kikoeru](https://github.com/nortonandrews/kikoeru)

### Disclaimer
As open-source software, this project contains no copyrighted or otherwise unlawful content. The program is designed for individual users to manage legal data that they own.  
The author cannot prevent content providers (such as websites) or other users from using this program to provide infringing or otherwise illegal content. The author has no connection with any content provider using this program, provides them no technical support, and bears no legal responsibility for improper use.

### License
GNU General Public License v3.0
