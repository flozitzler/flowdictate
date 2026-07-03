// keymon — emits "toggle\n" when Option+Command are pressed together.
// Uses a CGEventTap (low-level, reliable) instead of NSEvent monitors,
// which silently miss flagsChanged events on some macOS versions.
// Build: clang -framework Cocoa -framework ApplicationServices -fobjc-arc keymon.m -o keymon
#import <Cocoa/Cocoa.h>
#import <ApplicationServices/ApplicationServices.h>

static BOOL fired = NO;
static CFMachPortRef tap = NULL;

static CGEventRef callback(CGEventTapProxy proxy, CGEventType type, CGEventRef event, void *refcon) {
    if (type == kCGEventTapDisabledByTimeout || type == kCGEventTapDisabledByUserInput) {
        if (tap) CGEventTapEnable(tap, true); // macOS disables slow taps — re-arm
        return event;
    }
    if (type == kCGEventFlagsChanged) {
        CGEventFlags f = CGEventGetFlags(event);
        BOOL combo = (f & kCGEventFlagMaskAlternate) && (f & kCGEventFlagMaskCommand);
        if (combo && !fired) {
            fired = YES;
            printf("toggle\n");
            fflush(stdout);
        } else if (!combo) {
            fired = NO;
        }
    }
    return event; // always pass through unchanged
}

int main(void) {
    @autoreleasepool {
        NSDictionary *opts = @{(__bridge NSString *)kAXTrustedCheckOptionPrompt: @YES};
        if (!AXIsProcessTrustedWithOptions((__bridge CFDictionaryRef)opts)) {
            printf("no-ax\n");
            fflush(stdout);
            return 2;
        }

        tap = CGEventTapCreate(kCGSessionEventTap, kCGHeadInsertEventTap,
                               kCGEventTapOptionDefault,
                               CGEventMaskBit(kCGEventFlagsChanged),
                               callback, NULL);
        if (!tap) {
            printf("no-tap\n");
            fflush(stdout);
            return 3;
        }
        CFRunLoopSourceRef src = CFMachPortCreateRunLoopSource(kCFAllocatorDefault, tap, 0);
        CFRunLoopAddSource(CFRunLoopGetCurrent(), src, kCFRunLoopCommonModes);
        CGEventTapEnable(tap, true);

        printf("ready\n");
        fflush(stdout);
        CFRunLoopRun();
    }
    return 0;
}
