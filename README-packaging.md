# X Automation App Packaging Guide

This guide explains how to package the X Automation App into a standalone application that can be shared with others without requiring them to install Node.js or npm.

## Prerequisites

Before packaging, ensure you have:

1. Node.js and npm installed
2. All project dependencies installed (run `npm install`)

## Packaging Steps

### For Windows

To package the application for Windows:

```bash
npm run package-win
```

This will:

1. Clean and rebuild the application
2. Package it into a standalone Windows executable with proper app icon
3. Create the packaged application directly under the `release-builds` folder

### For macOS

To package the application for macOS:

```bash
npm run package-mac
```

## App Icon

The application includes a custom app icon that will be displayed in:

-   File Explorer
-   Taskbar
-   Task Manager
-   Desktop shortcuts (if created)
-   Application window title bar

The app uses an ICO file for Windows and a PNG file for macOS to ensure proper display.

## Sharing the Packaged App

After packaging the app, you can share it with others by:

1. Navigating to the `release-builds` folder
2. Zipping the entire application folder (e.g., `x-automation-app-win32-x64`)
3. Sharing the zip file with your testers

Users can then unzip the file and directly run the executable (.exe) file within.

## Notes

-   No installation is required - the app runs as a standalone executable
-   Supabase credentials are embedded directly in the code
-   The packaged app includes all necessary resources and dependencies

## Configuration

The app comes pre-configured with:

-   All necessary Supabase credentials embedded
-   Custom app icon for better branding
-   No extra configuration needed

Users will still need to:

-   Enter their X account credentials (email, username, password)
-   Enter a valid secret key for API access

## Troubleshooting

If the packaged app doesn't run correctly:

-   Ensure all files in the release directory are extracted before running
-   Some antivirus software may flag the app; add it to exceptions if needed
-   Windows users might need to click "More info" -> "Run anyway" if SmartScreen blocks it
-   Ensure the system meets minimum requirements (Windows 10+ or macOS 10.13+)
