@echo off
echo ========================================
echo X Automation App Packaging Script
echo ========================================

echo Cleaning and building the application...
call npm run clean-build

echo Installing Playwright browser...
call npx playwright install chromium

echo Getting browser cache path...
for /f "tokens=*" %%i in ('node -e "console.log(require('playwright-core')._driver.calculateBrowsersPath())"') do set BROWSER_PATH=%%i

echo Browser path: %BROWSER_PATH%

echo Creating temporary directory for browsers...
if not exist "browser-cache" mkdir "browser-cache"
echo Copying browser files...
xcopy /E /I /Y "%BROWSER_PATH%\*" "browser-cache"

echo Packaging the application...
call electron-packager . --platform=win32 --arch=x64 --overwrite --out=release-builds --asar --prune=true --icon=assets/icons/icon.ico --win32metadata.FileDescription="X Automation App" --win32metadata.ProductName="X Automation App" --win32metadata.InternalName="X Automation App" --ignore="^/supabase|^/scripts" --extra-resource="browser-cache"

echo Cleaning up...
rmdir /S /Q "browser-cache"

echo Packaging complete!
echo The application has been packaged to: release-builds\x-automation-app-win32-x64 