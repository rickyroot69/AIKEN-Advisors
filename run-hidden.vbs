Set objShell = CreateObject("WScript.Shell")
objShell.CurrentDirectory = WScript.Arguments(0)
objShell.Run "node server.js", 0, False
