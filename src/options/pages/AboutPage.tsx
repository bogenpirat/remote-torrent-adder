export default function AboutPage() {
  return (
    <div>
      <h1>About Remote Torrent Adder</h1>
      <p>This extension allows you to automatically add torrents to your torrent client without having to download a torrent file and opening your torrent client.</p>
      <h2>RTA v2 (Manifest V3)</h2>
      <p>A lot of things have changed with Chrome's insistence on Manifest V3. This has prompted a complete rewrite of this project. Some features were removed, others were improved, some new stuff was added. I've tried to migrate old configurations, but it's a good possibility that some things don't work. Should you see problems after migration to RTA v2.x from RTA v1.x, please reinstall the extension and reconfigure it. If you're faced with bugs or problems on a clean install, file an issue at the GitHub repo below.</p>
      <h2>Support, Source, Contact</h2>
      <p>Take a look at the GitHub repository: <a href="https://github.com/bogenpirat/remote-torrent-adder" target="_blank">https://github.com/bogenpirat/remote-torrent-adder</a></p>
      <UsageSection />
      <h1>Settings</h1>
      <h2>Primary Client</h2>
      <p>Clients that are not the first in the Settings list have a button that allows you to promote them to the primary client. The primary client will be the one that is used if you just left-click on a (recognized) torrent link.</p>
      <h2>Relative Path</h2>
      <p>Should be optional for some clients, but is available for all of them in case you use a reverse proxy.</p>
      <h2>Auto Label/Dir Settings</h2>
      <p>This feature allows you to automatically assign labels and destination directories based on the contents of a torrent. Each rule can combine two kinds of criteria: <em>Tracker URL</em>, matched against every tracker announced by the torrent, and <em>File in torrent</em>, matched against the full relative path of every file it contains. A sub-string works, but every criterion is evaluated as a regular expression.</p>
      <p>All criteria of a rule must match for it to apply, and the first matching rule wins. File criteria are matched case-insensitively. Magnet links announce their trackers, so tracker criteria apply to them as well; they carry no file list until the torrent is fetched by the client, so file criteria never match a magnet link.</p>
      <p>To check your rules without adding anything anywhere, use <em>Test these rules</em> below the rule list: drop a .torrent file onto it or paste a magnet link, and it will show you the resulting label and directory along with exactly which criterion matched what. Everything is evaluated locally in your browser.</p>
    </div>
  );
}

function UsageSection() {
  return (
    <>
      <h1>Usage</h1>
      <h2>Address Bar Keyword</h2>
      <p>
        Type <code>rta</code> into the address bar, press space, and enter a torrent or magnet link to add it
        without having to click it on a page:
      </p>
      <ul>
        <li><code>rta &lt;link&gt;</code> sends it to the primary client.</li>
        <li>
          <code>rta &lt;link&gt; &lt;client&gt;</code> sends it to the client with that name in the WebUIs list.
          Part of the name is enough if only one client matches, and so is its position in the list,
          e.g. <code>2</code>.
        </li>
      </ul>
    </>
  );
}
